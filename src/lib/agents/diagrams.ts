import type { Diagram } from "@prisma/client";
import { runAgentJson, aiReady, pickModel } from "../ai/providers";
import { db } from "../db";
import { features } from "../env";
import type { AgentContext, BrdResult, PlanResult } from "./types";

/**
 * Diagram suite.
 *
 * Every approved brief gets the pictures a BA would normally draw by hand:
 * a process flow, BPMN-style lanes, a state machine, an architecture view and a
 * cross-organisation impact map (who needs training or a process change).
 *
 * Output is Mermaid source. That renders in GitHub, Jira, Confluence, Notion and
 * most docs tools, and the BA can edit it as text. Deterministic fallbacks mean
 * a suite always exists even when the model is unavailable.
 */

export type DiagramKind = "process" | "bpmn" | "state" | "architecture" | "cross-org";

export interface DiagramSpec {
  kind: DiagramKind;
  label: string;
  step: string;
  /** Mermaid root keyword the source must start with. */
  root: string;
}

export const DIAGRAM_SPECS: DiagramSpec[] = [
  { kind: "process", label: "Process flow", step: "Drawing the end-to-end process flow", root: "flowchart" },
  { kind: "bpmn", label: "BPMN lanes", step: "Drawing the BPMN-style swimlanes", root: "flowchart" },
  { kind: "state", label: "State machine", step: "Drawing the state machine", root: "stateDiagram-v2" },
  { kind: "architecture", label: "Architecture", step: "Drawing the architecture view", root: "flowchart" },
  { kind: "cross-org", label: "Cross-org impact", step: "Mapping departments, training and process changes", root: "flowchart" },
];

export const DIAGRAM_KINDS: DiagramKind[] = DIAGRAM_SPECS.map((spec) => spec.kind);

export function diagramLabel(kind: string): string {
  return DIAGRAM_SPECS.find((spec) => spec.kind === kind)?.label ?? kind;
}

export interface DiagramInput {
  title: string;
  description: string;
  acceptanceCriteria: string[];
  steps: string[];
  components: string[];
  screens: string[];
  integrations: string[];
}

export interface DiagramDraft {
  kind: DiagramKind;
  title: string;
  source: string;
  notes: string;
}

const MAX_SOURCE = 8000;

function sanitizeLabel(value: string, max = 60): string {
  const clean = value
    .replace(/[\r\n]+/g, " ")
    .replace(/["`<>{}[\]|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function nodeId(prefix: string, index: number): string {
  return `${prefix}${index}`;
}

function list(value: string[]): string[] {
  return value.map((item) => sanitizeLabel(item)).filter(Boolean);
}

/** Deterministic process flow from the plan steps. */
export function fallbackProcess(input: DiagramInput): DiagramDraft {
  const steps = list(input.steps).slice(0, 8);
  const body = steps.length
    ? steps
    : ["Confirm the brief", "Implement the change", "Verify acceptance criteria"];

  const lines = ["flowchart TD", `  S([${sanitizeLabel(input.title)}])`];
  let previous = "S";
  body.forEach((step, index) => {
    const id = nodeId("P", index + 1);
    lines.push(`  ${previous} --> ${id}[${step}]`);
    previous = id;
  });
  lines.push(`  ${previous} --> OK{Acceptance met?}`);
  lines.push("  OK -->|yes| DONE([Released])");
  lines.push("  OK -->|no| FIX[Fix and retest]");
  lines.push("  FIX --> OK");
  return {
    kind: "process",
    title: `Process flow — ${sanitizeLabel(input.title, 80)}`,
    source: lines.join("\n"),
    notes: "End-to-end flow from request to release, including the rework loop.",
  };
}

/** BPMN-style swimlanes. */
export function fallbackBpmn(input: DiagramInput): DiagramDraft {
  const criteria = list(input.acceptanceCriteria).slice(0, 3);
  const lines = [
    "flowchart LR",
    "  subgraph Customer",
    "    C1[Raise request]",
    "    C2[Review outcome]",
    "  end",
    "  subgraph BA",
    "    B1[Confirm brief]",
    "    B2[Draft requirements]",
    "  end",
    "  subgraph Delivery",
    "    D1[Implement]",
    "    D2[Verify]",
    "  end",
    "  C1 --> B1 --> B2 --> D1 --> D2 --> C2",
  ];
  criteria.forEach((criterion, index) => {
    lines.push(`  D2 -.->|check| Q${index + 1}[${criterion}]`);
  });
  return {
    kind: "bpmn",
    title: `BPMN lanes — ${sanitizeLabel(input.title, 80)}`,
    source: lines.join("\n"),
    notes: "Swimlanes across customer, BA and delivery, with acceptance checks.",
  };
}

/** State machine for the request/feature lifecycle. */
export function fallbackState(input: DiagramInput): DiagramDraft {
  const lines = [
    "stateDiagram-v2",
    "  [*] --> Requested",
    "  Requested --> Analysed: Brief confirmed",
    "  Analysed --> Approved: BRD accepted",
    "  Approved --> InProgress: Build starts",
    "  InProgress --> InReview: Change submitted",
    "  InReview --> InProgress: Defect found",
    "  InReview --> Done: Checks pass",
    "  Done --> [*]",
  ];
  return {
    kind: "state",
    title: `State machine — ${sanitizeLabel(input.title, 80)}`,
    source: lines.join("\n"),
    notes: "Lifecycle states and the transitions that move work forward or back.",
  };
}

/** Architecture view with real design-system and integration names. */
export function fallbackArchitecture(input: DiagramInput): DiagramDraft {
  const components = list(input.components).slice(0, 6);
  const integrations = list(input.integrations).slice(0, 5);
  const lines = [
    "flowchart LR",
    "  UI[Web interface]",
    "  API[Application API]",
    "  DB[(Database)]",
    "  UI --> API --> DB",
  ];
  components.forEach((component, index) => {
    const id = nodeId("C", index + 1);
    lines.push(`  UI --> ${id}[${component}]`);
  });
  integrations.forEach((integration, index) => {
    const id = nodeId("X", index + 1);
    lines.push(`  API --> ${id}[${integration}]`);
  });
  return {
    kind: "architecture",
    title: `Architecture — ${sanitizeLabel(input.title, 80)}`,
    source: lines.join("\n"),
    notes: "Interface, API, data store and the components/integrations it touches.",
  };
}

/** Cross-organisation impact and training map. */
export function fallbackCrossOrg(input: DiagramInput): DiagramDraft {
  const title = sanitizeLabel(input.title, 70);
  const lines = [
    "flowchart TD",
    `  R[${title} release] --> OPS[Operations]`,
    "  R --> SUP[Support]",
    "  R --> FIN[Finance]",
    "  R --> SALES[Sales]",
    "  OPS --> O1[Update SOP]",
    "  OPS --> O2[Team training]",
    "  SUP --> S1[Support macros and FAQs]",
    "  FIN --> F1[Check reporting and controls]",
    "  SALES --> L1[Update collateral]",
  ];
  return {
    kind: "cross-org",
    title: `Cross-org impact — ${sanitizeLabel(input.title, 80)}`,
    source: lines.join("\n"),
    notes: "Departments affected by the release and the training or process change each needs.",
  };
}

export function fallbackDiagrams(input: DiagramInput): DiagramDraft[] {
  return [
    fallbackProcess(input),
    fallbackBpmn(input),
    fallbackState(input),
    fallbackArchitecture(input),
    fallbackCrossOrg(input),
  ];
}

const MERMAID_FENCE = /```(?:mermaid)?\s*([\s\S]*?)```/i;
const SAFE_ROOT = /^(flowchart|graph|stateDiagram-v2|stateDiagram|sequenceDiagram|classDiagram|erDiagram)\b/;

/** Clean model output: strip fences, reject active content, cap length. */
export function sanitizeDiagramSource(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const fenced = raw.match(MERMAID_FENCE);
  let source = (fenced ? fenced[1] : raw).trim();
  if (!source) return null;
  if (/<script|javascript:|on\w+\s*=/i.test(source)) return null;
  if (!SAFE_ROOT.test(source)) return null;
  if (source.length > MAX_SOURCE) source = source.slice(0, MAX_SOURCE);
  return source;
}

/**
 * Merge model drafts with deterministic fallbacks: every kind is present
 * exactly once, in the canonical order, with a valid Mermaid root.
 */
export function normalizeDiagramDrafts(
  json: unknown,
  input: DiagramInput
): DiagramDraft[] {
  const fallbacks = fallbackDiagrams(input);
  const raw = (json as { diagrams?: unknown } | null)?.diagrams;
  const entries = Array.isArray(raw) ? raw : [];

  return DIAGRAM_SPECS.map((spec, index) => {
    const match = entries.find((entry) => {
      const value = entry as { kind?: unknown };
      return String(value?.kind ?? "").trim() === spec.kind;
    }) as Record<string, unknown> | undefined;

    if (!match) return fallbacks[index];

    const source = sanitizeDiagramSource(match.source);
    if (!source) return fallbacks[index];

    const title = sanitizeLabel(String(match.title ?? "").trim(), 90) || fallbacks[index].title;
    return {
      kind: spec.kind,
      title,
      source,
      notes: String(match.notes ?? "").trim().slice(0, 400),
    };
  });
}

const DIAGRAM_SYSTEM = `You are a senior business analyst drawing the diagrams that belong in an approved brief.
Return Mermaid source only (no images, no HTML). Rules:
- process: "flowchart TD" from trigger to outcome, include the rework loop.
- bpmn: "flowchart LR" with subgraphs as swimlanes (customer, BA, delivery, operations).
- state: "stateDiagram-v2" with the real states and named transitions.
- architecture: "flowchart LR" showing interface, API, data store, reused components and integrations.
- cross-org: "flowchart TD" showing departments affected by the release and the training, SOP or comms change each needs.
Keep each diagram under 40 nodes, use clear human labels, and do not invent components that are not in the context.

Reply with one JSON object only:
{ "diagrams": [ { "kind": "process" | "bpmn" | "state" | "architecture" | "cross-org", "title": string, "source": string, "notes": string } ] }
Include all five kinds exactly once.`;

export async function loadDesignContext(companyId: string): Promise<{
  components: string[];
  screens: string[];
}> {
  const [components, screens, assets] = await Promise.all([
    db.uiComponent.findMany({
      where: { project: { companyId } },
      take: 20,
      select: { name: true },
    }),
    db.screen.findMany({
      where: { project: { companyId } },
      take: 12,
      select: { name: true },
    }),
    db.companyAsset.findMany({
      where: {
        companyId,
        status: "active",
        kind: { in: ["prototype", "component", "design-rule", "screenshot"] },
      },
      take: 10,
      select: { title: true },
    }),
  ]);

  return {
    components: [...components.map((c) => c.name), ...assets.map((a) => a.title)].slice(0, 20),
    screens: screens.map((s) => s.name),
  };
}

/** Generate (or regenerate) the five diagrams for a request. */
export async function runDiagramSuite(
  ctx: AgentContext,
  plan: PlanResult,
  brd: BrdResult
): Promise<Diagram[]> {
  const requestId = ctx.request.id;
  const design = await loadDesignContext(ctx.request.companyId);
  const integrations = [
    ctx.repo ? `GitHub repo ${ctx.repo}` : "",
    "Jira",
  ].filter(Boolean);

  const input: DiagramInput = {
    title: ctx.request.title,
    description: ctx.request.description,
    acceptanceCriteria: brd.acceptanceCriteria,
    steps: plan.steps,
    components: design.components,
    screens: design.screens,
    integrations,
  };

  const model = pickModel("ba", ctx.modelRouting).model;
  const run = await db.agentRun.create({
    data: {
      requestId,
      role: "ba",
      status: "running",
      step: "Drawing process, BPMN, state, architecture and impact diagrams",
      model,
    },
  });

  let drafts: DiagramDraft[];
  let runError: string | null = null;

  try {
    if (!features.ai || !aiReady()) throw new Error("no AI provider is configured");
    const json = await runAgentJson<unknown>({
      role: "ba",
      routing: ctx.modelRouting ?? null,
      req: {
        system: DIAGRAM_SYSTEM,
        user: [
          `Request: ${input.title}`,
          `Description: ${input.description}`,
          "",
          "Acceptance criteria:",
          ...input.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`),
          "",
          "Implementation steps:",
          ...input.steps.map((s, i) => `${i + 1}. ${s}`),
          "",
          "Design-system components and assets:",
          input.components.length ? input.components.map((c) => `- ${c}`).join("\n") : "(none recorded)",
          "",
          "Screens:",
          input.screens.length ? input.screens.map((s) => `- ${s}`).join("\n") : "(none recorded)",
          "",
          `Integrations: ${integrations.join(", ")}`,
          "",
          "Draw all five diagrams.",
        ].join("\n"),
        maxTokens: 2600,
      },
    });
    drafts = normalizeDiagramDrafts(json, input);
  } catch (err) {
    runError = (err as Error).message;
    drafts = fallbackDiagrams(input);
    await ctx.log(
      `Diagram agent failed (${runError}); deterministic diagrams recorded — review before release.`,
      { error: runError }
    );
  }

  const saved: Diagram[] = [];
  for (const draft of drafts) {
    const row = await db.diagram.upsert({
      where: { requestId_kind: { requestId, kind: draft.kind } },
      create: {
        companyId: ctx.request.companyId,
        requestId,
        kind: draft.kind,
        title: draft.title,
        source: draft.source,
        notes: draft.notes,
        model: runError ? "fallback" : model,
      },
      update: {
        title: draft.title,
        source: draft.source,
        notes: draft.notes,
        model: runError ? "fallback" : model,
      },
    });
    saved.push(row);
    await ctx.log(`${diagramLabel(draft.kind)} diagram ready (${runError ? "fallback" : model}).`, {
      kind: draft.kind,
    });
  }

  await db.agentRun.update({
    where: { id: run.id },
    data: { status: runError ? "error" : "done", finishedAt: new Date(), error: runError },
  });

  return saved;
}

/** Mermaid blocks for the builder prompt and the pull-request body. */
export function diagramNotes(
  diagrams: { kind: string; title: string; source: string }[]
): string {
  return DIAGRAM_SPECS.map((spec) => {
    const diagram = diagrams.find((d) => d.kind === spec.kind);
    if (!diagram) return "";
    return `### ${spec.label}: ${diagram.title}\n\`\`\`mermaid\n${diagram.source}\n\`\`\``;
  })
    .filter(Boolean)
    .join("\n\n");
}
