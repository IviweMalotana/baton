import { db } from "../db";
import { completeJson, activeModel, aiReady } from "../ai/text";
import { features } from "../env";
import { latestDesignVersion, type DesignGraph } from "./graph";

/**
 * Generate a design proposal from a request/user story.
 *
 * There is no manual design editing: the request is the input, the current
 * DesignVersion is the base, and the result records the proposed screens and
 * the diff against the code truth. A failed model call falls back to a
 * deterministic keyword match so a proposal always exists.
 */

export interface ProposedScreen {
  id: string;
  name: string;
  route: string | null;
  purpose: string;
  states: string[];
  confidence: string;
  change: "new" | "changed" | "reused";
}

export interface DesignProposalResult {
  summary: string;
  screens: ProposedScreen[];
  components: Array<{ name: string; change: "new" | "reused"; detail: string }>;
  flows: string[];
  diff: Array<{ type: "new" | "changed" | "reused"; target: string; detail: string }>;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  try {
    return JSON.parse(raw ?? "") as T;
  } catch {
    return fallback;
  }
}

const STOP_WORDS = new Set([
  "able",
  "about",
  "after",
  "again",
  "also",
  "because",
  "been",
  "before",
  "being",
  "both",
  "could",
  "does",
  "each",
  "from",
  "have",
  "into",
  "more",
  "most",
  "must",
  "need",
  "only",
  "other",
  "over",
  "same",
  "should",
  "some",
  "such",
  "than",
  "that",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "under",
  "users",
  "using",
  "very",
  "want",
  "what",
  "when",
  "where",
  "which",
  "while",
  "will",
  "with",
  "would",
]);

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3 && !STOP_WORDS.has(word))
  );
}

function fallbackProposal(
  graph: DesignGraph,
  title: string,
  description: string
): DesignProposalResult {
  const words = tokens(`${title} ${description}`);
  const scored = graph.screens
    .map((screen) => {
      const haystack = `${screen.name} ${screen.purpose} ${screen.route ?? ""}`.toLowerCase();
      let score = 0;
      for (const word of words) if (haystack.includes(word)) score += 1;
      return { screen, score };
    })
    .sort((a, b) => b.score - a.score)
    .filter((item) => item.score > 0)
    .slice(0, 6);

  // With no honest match in the code, do not invent an affected screen: the
  // request adds a new one. That is the truth the baseline can support.
  const screens: ProposedScreen[] =
    scored.length > 0
      ? scored.map(({ screen }) => ({
          id: screen.id,
          name: screen.name,
          route: screen.route,
          purpose: screen.purpose || "Affected by this request.",
          states: screen.states,
          confidence: "proposed",
          change: "changed",
        }))
      : [
          {
            id: "proposal-new-screen",
            name: title,
            route: null,
            purpose: description.slice(0, 240) || "New screen for this request.",
            states: ["default", "empty", "error"],
            confidence: "proposed",
            change: "new",
          },
        ];

  return {
    summary:
      "Deterministic proposal from the request text. The model was unavailable, so this matches the request words against the code. Review the affected screens before the team builds.",
    screens,
    components: graph.components.slice(0, 12).map((component) => ({
      name: component.name,
      change: "reused" as const,
      detail: "Already in the codebase; reuse it rather than adding a new component.",
    })),
    flows: [],
    diff: screens.map((screen) => ({
      type: screen.change,
      target: screen.name,
      detail:
        screen.change === "new"
          ? "New screen proposed by this request."
          : "Affected by the request; confirm the states and copy.",
    })),
  };
}

export async function generateDesignProposal(
  requestId: string,
  force = false
): Promise<DesignProposalResult | null> {
  const request = await db.request.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      companyId: true,
      projectId: true,
      title: true,
      description: true,
      brd: { select: { narrative: true, gherkin: true, acceptanceCriteria: true } },
    },
  });
  if (!request) return null;

  const base = await latestDesignVersion(
    request.companyId,
    request.projectId ?? undefined
  );
  if (!base?.graph) return null;

  const existing = await db.designProposal.findFirst({
    where: { requestId, baseVersionId: base.id },
    select: { id: true },
  });
  if (existing && !force) return null;

  const graph = base.graph;
  const words = tokens(`${request.title} ${request.description}`);
  const relevant = graph.screens
    .map((screen) => {
      const haystack = `${screen.name} ${screen.purpose} ${screen.route ?? ""}`.toLowerCase();
      let score = 0;
      for (const word of words) if (haystack.includes(word)) score += 1;
      return { screen, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 60)
    .map((item) => item.screen);

  const current = relevant
    .map(
      (screen) =>
        `- ${screen.name} (${screen.route ?? "no route"}): ${screen.purpose || "no purpose"} [states: ${
          screen.states.join(", ") || "none"
        }]`
    )
    .join("\n");
  const components = graph.components
    .slice(0, 40)
    .map((component) => `- ${component.name}`)
    .join("\n");

  const system = `You are a senior product designer and business analyst. You are given the design truth derived from the existing codebase and one request/user story. Propose only the screens and component changes the request actually needs. Reuse existing components. Do not do a visual redesign and do not invent a new design system.

Reply with a single JSON object:
{
  "summary": string,
  "screens": [
    {
      "name": string,
      "route": string | null,
      "purpose": string,
      "change": "new" | "changed" | "reused",
      "states": string[]
    }
  ],
  "components": [{ "name": string, "change": "new" | "reused", "detail": string }],
  "flows": string[]
}`;

  const user = `Screens in the code (${relevant.length} most relevant of ${graph.screens.length}):\n${current || "(none)"}\n\nExisting components:\n${components || "(none)"}\n\nRequest: ${request.title}\n${request.description}\n\nBRD narrative:\n${request.brd?.narrative ?? "(not yet drafted)"}\n\nAcceptance criteria:\n${request.brd?.acceptanceCriteria ?? "[]"}`;

  let result: DesignProposalResult;
  let usedFallback = false;
  try {
    if (!features.ai || !aiReady()) throw new Error("no AI provider");
    // A reasoning model needs real room before it writes the answer.
    const json = await completeJson({ system, user, maxTokens: 6000 });
    const screens = Array.isArray(json.screens) ? json.screens : [];
    const proposed: ProposedScreen[] = screens
      .map((item, index) => {
        const row = item as Record<string, unknown>;
        const name = String(row.name ?? "").trim();
        if (!name) return null;
        const change =
          row.change === "new" || row.change === "reused" ? row.change : "changed";
        const matched = graph.screens.find(
          (screen) =>
            screen.name.toLowerCase() === name.toLowerCase() ||
            (row.route && screen.route === row.route)
        );
        return {
          id: matched?.id ?? `proposal-${index}`,
          name,
          route: typeof row.route === "string" ? row.route : matched?.route ?? null,
          purpose: String(row.purpose ?? matched?.purpose ?? "").trim(),
          states: Array.isArray(row.states)
            ? row.states.map(String)
            : matched?.states ?? [],
          confidence: "proposed",
          change,
        } as ProposedScreen;
      })
      .filter((item): item is ProposedScreen => Boolean(item));

    const componentRows = Array.isArray(json.components) ? json.components : [];
    const proposedComponents = componentRows
      .map((item) => {
        const row = item as Record<string, unknown>;
        const name = String(row.name ?? "").trim();
        if (!name) return null;
        return {
          name,
          change: row.change === "new" ? ("new" as const) : ("reused" as const),
          detail: String(row.detail ?? "").trim(),
        };
      })
      .filter(
        (item): item is { name: string; change: "new" | "reused"; detail: string } =>
          Boolean(item)
      );

    const diff = proposed.map((screen) => ({
      type: screen.change,
      target: screen.name,
      detail:
        screen.change === "new"
          ? "New screen proposed by this request."
          : "Existing screen affected by this request.",
    }));

    result = {
      summary: String(json.summary ?? "").trim() || "Design proposal generated from the request.",
      screens: proposed,
      components: proposedComponents,
      flows: Array.isArray(json.flows) ? json.flows.map(String) : [],
      diff,
    };
    if (proposed.length === 0) {
      console.warn(
        `[design] model returned no screens for ${requestId}; keys: ${Object.keys(json).join(",")}`
      );
      usedFallback = true;
      result = fallbackProposal(graph, request.title, request.description);
    }
  } catch (error) {
    console.warn(
      `[design] proposal model failed for ${requestId}:`,
      (error as Error).message
    );
    usedFallback = true;
    result = fallbackProposal(graph, request.title, request.description);
  }

  if (result.screens.length === 0) {
    usedFallback = true;
    result = fallbackProposal(graph, request.title, request.description);
  }

  const previous = await db.designProposal.findFirst({
    where: { requestId },
    orderBy: { createdAt: "desc" },
    select: { version: true },
  });

  await db.designProposal.create({
    data: {
      companyId: request.companyId,
      requestId,
      baseVersionId: base.id,
      status: "draft",
      version: (previous?.version ?? 0) + 1,
      summary: result.summary,
      proposedJson: JSON.stringify({
        screens: result.screens,
        components: result.components,
        flows: result.flows,
      }),
      diffJson: JSON.stringify(result.diff),
      model: usedFallback ? "fallback" : activeModel(),
    },
  });

  return result;
}
