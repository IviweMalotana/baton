import { aiReady, pickModel, runAgentJson } from "../ai/providers";
import { db } from "../db";
import { features } from "../env";
import {
  PRODUCT_DECISIONS,
  PRODUCT_DECISION_ORDER,
  type ProductDecisionValue,
} from "../domain";

/**
 * Portfolio-level product-owner triage.
 *
 * A single request triage answers "should this be built?". Portfolio triage
 * answers "what should we build first?" — every open, unaccepted request is
 * ranked against the others in one pass, and the result is stored as
 * `ProductDecision.portfolioRank`.
 *
 * Guarantees:
 * - BA-accepted decisions are never rewritten. They are excluded from the batch
 *   and re-checked at write time.
 * - A ranking is a recommendation only: it is stored unvalidated and logged.
 * - When AI is unavailable the BA still gets a deterministic ordering (existing
 *   decisions first, then value, risk and confidence) with an explicit label.
 */

export const PORTFOLIO_MAX = 40;
const MAX_SUMMARY = 500;

export type PortfolioDecision = ProductDecisionValue | "REVIEW";

export type PortfolioCandidate = {
  requestId: string;
  title: string;
  type: string;
  priority: string;
  status: string;
  summary: string;
  decision: PortfolioDecision | null;
  value: number | null;
  risk: number | null;
  confidence: number | null;
};

export type RankedPortfolioDecision = {
  requestId: string;
  decision: PortfolioDecision;
  rank: number;
  rationale: string;
  value: number | null;
  risk: number | null;
  confidence: number | null;
  dependencies: string[];
};

export type PortfolioTriageResult = {
  decisions: RankedPortfolioDecision[];
  model: string;
  error: string | null;
};

function clampScore(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(5, Math.max(1, Math.round(n)));
}

function compact(value: string, limit: number): string {
  const flat = value.trim().replace(/\s+/g, " ");
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat;
}

function scoreText(score: number | null): string {
  return score === null ? "?" : `${score}/5`;
}

export function decisionOrder(decision: string | null | undefined): number {
  if (!decision) return PRODUCT_DECISION_ORDER.REVIEW;
  return PRODUCT_DECISION_ORDER[decision] ?? PRODUCT_DECISION_ORDER.REVIEW;
}

/**
 * The compact portfolio brief handed to the product owner. One block per
 * request, with the facts the model can actually reason about.
 */
export function buildPortfolioBrief(candidates: PortfolioCandidate[]): string {
  const blocks = candidates.map((candidate, index) => {
    const current = candidate.decision
      ? `current: ${candidate.decision} · value ${scoreText(candidate.value)} · risk ${scoreText(
          candidate.risk
        )} · confidence ${scoreText(candidate.confidence)}`
      : "current: not triaged";
    const summary = candidate.summary.trim()
      ? `summary: ${compact(candidate.summary, MAX_SUMMARY)}`
      : "summary: (none)";
    return [
      `${index + 1}. requestId=${candidate.requestId} | ${candidate.type} | priority ${candidate.priority} | ${candidate.status} | ${candidate.title}`,
      `   ${current}`,
      `   ${summary}`,
    ].join("\n");
  });

  return [
    `Open requests (${candidates.length}). Rank all of them from 1 (build first) to ${candidates.length}.`,
    "",
    blocks.join("\n\n"),
  ].join("\n");
}

function decisionEntries(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  if (json && typeof json === "object") {
    const record = json as Record<string, unknown>;
    if (Array.isArray(record.decisions)) return record.decisions;
    if (Array.isArray(record.ranking)) return record.ranking;
    if (Array.isArray(record.items)) return record.items;
  }
  throw new Error("Product owner returned no decisions list");
}

/**
 * Validate and normalise the model's ranking against the candidates we sent.
 * Unknown ids are dropped, invalid decisions throw, and ranks are renumbered so
 * gaps or duplicate ranks cannot leak into the queue.
 */
export function normalizePortfolioDecisions(
  json: unknown,
  candidates: PortfolioCandidate[]
): { decisions: RankedPortfolioDecision[]; missing: string[] } {
  const validIds = new Set(candidates.map((candidate) => candidate.requestId));
  const seen = new Set<string>();
  const parsed: RankedPortfolioDecision[] = [];

  for (const raw of decisionEntries(json)) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const requestId = String(entry.requestId ?? entry.id ?? "").trim();
    if (!validIds.has(requestId) || seen.has(requestId)) continue;
    seen.add(requestId);

    const rawDecision = String(entry.decision ?? "").trim().toUpperCase();
    const decision = PRODUCT_DECISIONS.find((value) => value === rawDecision);
    if (!decision) {
      throw new Error(
        `Product owner returned an unknown decision for ${requestId}: ${rawDecision || "(empty)"}`
      );
    }

    const dependencies = Array.isArray(entry.dependencies)
      ? entry.dependencies.map((value) => String(value).trim()).filter(Boolean)
      : [];
    const rawRank = Number(entry.rank);
    parsed.push({
      requestId,
      decision,
      rank: Number.isFinite(rawRank) && rawRank > 0 ? Math.floor(rawRank) : Number.MAX_SAFE_INTEGER,
      rationale: String(entry.rationale ?? "").trim(),
      value: clampScore(entry.value),
      risk: clampScore(entry.risk),
      confidence: clampScore(entry.confidence),
      dependencies,
    });
  }

  parsed.sort((a, b) => a.rank - b.rank);
  const decisions = parsed.map((decision, index) => ({ ...decision, rank: index + 1 }));
  const missing = candidates
    .map((candidate) => candidate.requestId)
    .filter((requestId) => !seen.has(requestId));

  return { decisions, missing };
}

/**
 * Deterministic ordering used when no AI provider is configured. It cannot
 * judge new work, so un-decided requests stay `REVIEW` at the end.
 */
export function fallbackPortfolio(candidates: PortfolioCandidate[]): RankedPortfolioDecision[] {
  return [...candidates]
    .sort(
      (a, b) =>
        decisionOrder(a.decision) - decisionOrder(b.decision) ||
        (b.value ?? 0) - (a.value ?? 0) ||
        (a.risk ?? 6) - (b.risk ?? 6) ||
        (b.confidence ?? 0) - (a.confidence ?? 0) ||
        a.title.localeCompare(b.title)
    )
    .map((candidate, index) => ({
      requestId: candidate.requestId,
      decision: candidate.decision ?? "REVIEW",
      rank: index + 1,
      rationale:
        candidate.decision === null || candidate.decision === "REVIEW"
          ? "Not triaged yet. The product owner is unavailable, so this needs a BA decision."
          : `Existing decision ${candidate.decision} ordered by value, risk and confidence.`,
      value: candidate.value,
      risk: candidate.risk,
      confidence: candidate.confidence,
      dependencies: [],
    }));
}

const PORTFOLIO_SYSTEM = `You are the product owner of a small software team doing portfolio triage.
You receive every open request at once and must rank them against each other.

Choose one decision per request:
- NOW: build it in the next sprint.
- NEXT: worth doing right after the current sprint, or once a named dependency lands.
- LATER: plausible someday, not worth planning now.
- NO: should not be built as described.

Then rank the whole list from 1 (build first) to N (build last). The ranking is
relative: if several requests are NOW, order them by customer value, urgency and
delivery risk. Prefer customer-visible value, cheap high-confidence fixes, and
work that unblocks other work. Do not mark everything NOW, and do not let a loud
title outrank real impact.

Reply with one JSON object only, matching exactly this shape:
{
  "decisions": [
    {
      "requestId": string,      // exactly the id given below
      "decision": "NOW" | "NEXT" | "LATER" | "NO",
      "rank": number,           // 1..N, unique
      "rationale": string,      // 1-3 sentences of business reasoning
      "value": number,          // 1-5
      "risk": number,           // 1-5 (5 = highest risk)
      "confidence": number,     // 1-5
      "dependencies": string[]  // concrete blockers; can be empty
    }
  ]
}
Include every request exactly once. Use only the requestId values provided.`;

/**
 * Rank every open, unaccepted request for a company. Recommendations are
 * persisted unvalidated; accepted decisions are left untouched.
 */
export async function runPortfolioTriage(companyId: string): Promise<PortfolioTriageResult> {
  const rows = await db.request.findMany({
    where: { companyId, status: { notIn: ["DONE"] } },
    orderBy: { updatedAt: "desc" },
    take: PORTFOLIO_MAX,
    include: { productDecision: true },
  });

  const openRows = rows.filter((row) => !row.productDecision?.validatedAt);
  const candidates: PortfolioCandidate[] = openRows.map((row) => ({
    requestId: row.id,
    title: row.title,
    type: row.type,
    priority: row.priority,
    status: row.status,
    summary: row.discoveryBrief?.trim() ? row.discoveryBrief : row.description,
    decision: (row.productDecision?.decision as PortfolioDecision | undefined) ?? null,
    value: row.productDecision?.value ?? null,
    risk: row.productDecision?.risk ?? null,
    confidence: row.productDecision?.confidence ?? null,
  }));

  if (candidates.length === 0) {
    return {
      decisions: [],
      model: "none",
      error: "Nothing to triage — every open request already has an accepted decision.",
    };
  }

  let decisions: RankedPortfolioDecision[];
  let model: string;
  let error: string | null = null;

  try {
    if (!features.ai || !aiReady()) throw new Error("no AI provider is configured");
    model = pickModel("product", null).model;
    const json = await runAgentJson<unknown>({
      role: "product",
      routing: null,
      req: {
        system: PORTFOLIO_SYSTEM,
        user: buildPortfolioBrief(candidates),
        maxTokens: 2400,
      },
    });

    const normalized = normalizePortfolioDecisions(json, candidates);
    if (normalized.decisions.length === 0) {
      throw new Error("Product owner returned no usable decisions");
    }

    // Requests the model skipped keep their existing decision, ranked last.
    const missing = candidates.filter(
      (candidate) => !normalized.decisions.some((d) => d.requestId === candidate.requestId)
    );
    const appended = missing.map((candidate, index) => ({
      requestId: candidate.requestId,
      decision: candidate.decision ?? ("REVIEW" as const),
      rank: normalized.decisions.length + index + 1,
      rationale: "The product owner did not rank this request; its previous decision was kept.",
      value: candidate.value,
      risk: candidate.risk,
      confidence: candidate.confidence,
      dependencies: [],
    }));

    decisions = [...normalized.decisions, ...appended];
  } catch (err) {
    error = (err as Error).message;
    model = "fallback";
    decisions = fallbackPortfolio(candidates);
  }

  const previous = new Map(openRows.map((row) => [row.id, row.productDecision]));
  const changed: RankedPortfolioDecision[] = [];

  for (const decision of decisions) {
    const prior = previous.get(decision.requestId);
    const nextDecision =
      decision.decision === "REVIEW" ? (prior?.decision ?? "REVIEW") : decision.decision;

    const fields = {
      decision: nextDecision,
      rationale: decision.rationale,
      value: decision.value,
      risk: decision.risk,
      confidence: decision.confidence,
      dependencies: JSON.stringify(decision.dependencies),
      model,
      portfolioRank: decision.rank,
    };

    // Never overwrite an accepted decision, even if it was accepted mid-run.
    const updates = await db.productDecision.updateMany({
      where: { requestId: decision.requestId, validatedAt: null },
      data: fields,
    });
    if (updates.count === 0) {
      const current = await db.productDecision.findUnique({
        where: { requestId: decision.requestId },
      });
      if (!current) {
        await db.productDecision.create({
          data: { requestId: decision.requestId, ...fields },
        });
      }
    }

    if (
      !prior ||
      prior.decision !== nextDecision ||
      prior.portfolioRank !== decision.rank ||
      prior.rationale !== decision.rationale
    ) {
      changed.push(decision);
    }
  }

  if (changed.length > 0) {
    await db.pipelineEvent.createMany({
      data: changed.map((decision) => ({
        requestId: decision.requestId,
        stage: "product",
        level: error ? "warn" : "info",
        message: [
          `Portfolio triage: ${decision.decision} at rank ${decision.rank} of ${decisions.length} (${model}).`,
          decision.rationale,
        ]
          .filter(Boolean)
          .join(" "),
        data: JSON.stringify({
          decision: decision.decision,
          rank: decision.rank,
          value: decision.value,
          risk: decision.risk,
          confidence: decision.confidence,
          model,
        }),
      })),
    });
  }

  return { decisions, model, error };
}
