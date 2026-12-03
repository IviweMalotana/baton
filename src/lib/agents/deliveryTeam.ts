import type { DeliveryTask, ProductDecision } from "@prisma/client";
import {
  PRODUCT_DECISIONS,
  type ProductDecisionValue,
} from "../domain";
import { runAgentJson, runAgentText, aiReady, pickModel } from "../ai/providers";
import { db } from "../db";
import { features } from "../env";
import type { AgentContext, BrdResult, PlanResult } from "./types";

/**
 * The specialist delivery team.
 *
 * After the BRD is approved, Baton runs a small sprint rather than jumping
 * straight from plan to code:
 *
 *   Product owner triage (NOW / NEXT / LATER / NO)
 *     → UX · copy · frontend · backend · DevOps · QA · release · docs
 *     → the BA validates each handoff
 *     → only then does the builder run.
 *
 * Every agent drafts from the BRD, the plan, the company methodology/writing
 * style and the company's strict asset library (prototypes, components, design
 * and copy rules, brand docs). Outputs are drafts, never approvals: only the BA
 * can mark a `DeliveryTask` validated.
 *
 * The pure helpers at the bottom (role list, brief builder, asset filtering,
 * gate check, fallbacks) are unit-tested in `scripts/test-delivery-team.ts`
 * without a database or network.
 */

// ---------------------------------------------------------------------------
// Roles and assets
// ---------------------------------------------------------------------------

/** The eight specialist roles that must each produce a handoff. */
export type DeliveryRole =
  | "ux"
  | "copy"
  | "frontend"
  | "backend"
  | "devops"
  | "qa"
  | "release"
  | "docs";

export const TEAM_ROLES: DeliveryRole[] = [
  "ux",
  "copy",
  "frontend",
  "backend",
  "devops",
  "qa",
  "release",
  "docs",
];

export interface RoleSpec {
  label: string;
  titlePrefix: string;
  /** AgentRun step label shown in the live activity feed. */
  step: string;
  /** What this role's handoff must cover. */
  focus: string[];
}

export const TEAM_ROLE_SPECS: Record<DeliveryRole, RoleSpec> = {
  ux: {
    label: "UX designer",
    titlePrefix: "UX flow and states",
    step: "Drafting UX flow, states and components",
    focus: [
      "The end-to-end user flow from entry point to success state",
      "Screens and layout at desktop and mobile widths",
      "Loading, empty, error and permission states",
      "Existing components and design-system assets to reuse",
      "Accessibility notes (focus order, labels, contrast)",
      "Open questions for the BA",
    ],
  },
  copy: {
    label: "Copywriter",
    titlePrefix: "Copy for UI, release and help",
    step: "Writing UI, release and help copy",
    focus: [
      "Every new or changed UI label, heading, button and helper text",
      "Empty, loading, error and success copy",
      "Release-note language for customers",
      "Help-article voice and terminology",
      "Terms to prefer or avoid, per the company copy rules",
    ],
  },
  frontend: {
    label: "Frontend engineer",
    titlePrefix: "Frontend implementation",
    step: "Drafting the frontend component plan",
    focus: [
      "Components to add or change, and where they live",
      "Client and server state handling",
      "Responsive behaviour and breakpoints",
      "Accessibility and keyboard behaviour",
      "Component/unit test notes",
    ],
  },
  backend: {
    label: "Backend engineer",
    titlePrefix: "Backend data and API",
    step: "Drafting the backend data and API plan",
    focus: [
      "Data model and schema changes, if any",
      "API/route contracts, request and response shapes",
      "Permissions and tenant/company scoping",
      "Migration and backfill plan",
      "Failure modes, retries and test notes",
    ],
  },
  devops: {
    label: "DevOps engineer",
    titlePrefix: "Deploy, observability and rollback",
    step: "Drafting the deploy, observability and rollback plan",
    focus: [
      "Deploy path and environment variables",
      "Secrets to add or rotate (names only, never values)",
      "Observability: logs, metrics and alerts",
      "Rollback plan and runbook steps",
      "Work only a human or an MCP tool can action",
    ],
  },
  qa: {
    label: "QA tester",
    titlePrefix: "QA test plan and traceability",
    step: "Writing the QA test plan and traceability",
    focus: [
      "A test per acceptance criterion",
      "Edge cases (empty, limit, concurrent, permissions)",
      "Automation candidates",
      "Acceptance traceability (criterion → test)",
      "Regression risk areas",
    ],
  },
  release: {
    label: "Release notes drafter",
    titlePrefix: "Release notes",
    step: "Drafting customer, technical and internal release notes",
    focus: [
      "A customer-facing release note",
      "A technical note for engineers and support",
      "An internal note covering rollout, risks and dependencies",
      "Follow-ups the team still owes",
    ],
  },
  docs: {
    label: "Help articles drafter",
    titlePrefix: "Help article",
    step: "Drafting the help article",
    focus: [
      "Help-article title and audience",
      "Step-by-step instructions",
      "FAQs",
      "Screenshots or assets needed",
      "Where the article should live in the help centre",
    ],
  },
};

export function roleLabel(role: string): string {
  return TEAM_ROLE_SPECS[role as DeliveryRole]?.label ?? role;
}

export type AssetKind =
  | "prototype"
  | "screenshot"
  | "component"
  | "design-rule"
  | "copy-rule"
  | "brand"
  | "document"
  | "other";

/** Which company assets each specialist must read (see docs/DELIVERY-TEAM.md). */
export const ASSET_KINDS_BY_ROLE: Record<DeliveryRole, AssetKind[]> = {
  ux: ["prototype", "screenshot", "component", "design-rule", "brand"],
  copy: ["copy-rule", "brand", "prototype"],
  frontend: ["component", "design-rule", "brand"],
  backend: ["document", "other"],
  devops: ["document", "other"],
  qa: ["design-rule", "copy-rule", "prototype"],
  release: ["copy-rule", "brand"],
  docs: ["copy-rule", "brand"],
};

/** The product owner reads business/brand context, not the design system. */
export const PRODUCT_ASSET_KINDS: AssetKind[] = ["brand", "document", "other"];

/** Structural shape of a `CompanyAsset` row; keeps the pure helpers testable. */
export interface AssetLike {
  kind: string;
  title: string;
  content?: string | null;
  url?: string | null;
  status?: string | null;
}

const MAX_ASSET_CONTENT = 1200;
const MAX_ASSET_TOTAL = 6000;

export function filterAssetsForRole(
  role: DeliveryRole,
  assets: AssetLike[]
): AssetLike[] {
  const kinds = new Set(ASSET_KINDS_BY_ROLE[role].map(String));
  return assets.filter(
    (a) =>
      (!a.status || a.status === "active") && kinds.has(a.kind) && Boolean(a.title)
  );
}

/** Render company assets for a prompt. Empty string when nothing applies. */
export function assetContextForKinds(kinds: AssetKind[], assets: AssetLike[]): string {
  const wanted = new Set(kinds.map(String));
  const relevant = assets.filter(
    (a) => (!a.status || a.status === "active") && wanted.has(a.kind) && Boolean(a.title)
  );
  if (relevant.length === 0) return "";

  const parts: string[] = [];
  let used = 0;
  for (const asset of relevant) {
    const content = (asset.content ?? "").trim();
    const trimmed =
      content.length > MAX_ASSET_CONTENT
        ? `${content.slice(0, MAX_ASSET_CONTENT)}…`
        : content;
    const block = [
      `--- [${asset.kind}] ${asset.title}`,
      asset.url?.trim() ? `url: ${asset.url.trim()}` : "",
      trimmed,
    ]
      .filter(Boolean)
      .join("\n");
    if (used + block.length > MAX_ASSET_TOTAL) break;
    parts.push(block);
    used += block.length;
  }
  return parts.join("\n\n");
}

export function buildAssetContext(role: DeliveryRole, assets: AssetLike[]): string {
  return assetContextForKinds(ASSET_KINDS_BY_ROLE[role], assets);
}

/** Active assets for a company — the only assets an agent may read. */
export async function loadCompanyAssets(companyId: string): Promise<AssetLike[]> {
  try {
    const rows = await db.companyAsset.findMany({
      where: { companyId, status: "active" },
      orderBy: { updatedAt: "desc" },
      take: 40,
      select: { kind: true, title: true, content: true, url: true, status: true },
    });
    return rows;
  } catch {
    // An asset-library hiccup must never block the sprint; agents then work
    // from the BRD/plan alone (and their prompt says no assets were available).
    return [];
  }
}

// ---------------------------------------------------------------------------
// Deterministic task briefs (pure)
// ---------------------------------------------------------------------------

export interface TaskBriefInput {
  title: string;
  description: string;
  designPrototypeUrl?: string | null;
  discoveryBrief?: string;
}

export interface TeamTaskDraft {
  role: DeliveryRole;
  title: string;
  brief: string;
  sortOrder: number;
  step: string;
}

const MAX_BRIEF_DESCRIPTION = 1200;
const MAX_BRIEF_NARRATIVE = 1800;

/**
 * Build one deterministic assignment per specialist role from the approved BRD
 * and the implementation plan. The brief is what the BA reviews alongside the
 * agent's output, so it names the work explicitly instead of saying
 * "do the feature".
 */
export function buildTaskBriefs(
  request: TaskBriefInput,
  brd: BrdResult,
  plan: PlanResult
): TeamTaskDraft[] {
  const criteria =
    brd.acceptanceCriteria.length > 0
      ? brd.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n")
      : "(no acceptance criteria were drafted)";
  const steps =
    plan.steps.length > 0
      ? plan.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")
      : "(no implementation steps were planned)";

  const description = truncate(request.description.trim(), MAX_BRIEF_DESCRIPTION);
  const narrative = truncate(brd.narrative.trim(), MAX_BRIEF_NARRATIVE);

  const constraints = [
    request.designPrototypeUrl
      ? `Prototype or mockup: ${request.designPrototypeUrl}`
      : "",
    brd.devOpsNotes.length > 0
      ? `DevOps notes (human or MCP work):\n${brd.devOpsNotes.map((n) => `- ${n}`).join("\n")}`
      : "",
    "Reuse only approved company assets — do not invent a design system, component or brand voice.",
  ].filter(Boolean);

  return TEAM_ROLES.map((role, index) => {
    const spec = TEAM_ROLE_SPECS[role];
    const brief = [
      "## Assignment",
      `You are the ${spec.label}. Produce the ${spec.label.toLowerCase()} handoff for this request.`,
      "",
      "## What this handoff must cover",
      ...spec.focus.map((f) => `- ${f}`),
      "",
      "## Request",
      `Title: ${request.title}`,
      description,
      request.discoveryBrief?.trim()
        ? `Confirmed discovery brief:\n${truncate(request.discoveryBrief.trim(), MAX_BRIEF_NARRATIVE)}`
        : "",
      "",
      "## Approved BRD",
      narrative || "(no narrative was drafted)",
      "",
      "Acceptance criteria:",
      criteria,
      "",
      "## Implementation plan",
      plan.summary.trim(),
      "",
      steps,
      plan.files.length > 0
        ? `Likely files or areas:\n${plan.files.map((f) => `- ${f}`).join("\n")}`
        : "",
      "",
      "## Constraints",
      ...constraints.map((c) => `- ${c}`),
      "",
      "Return the handoff only: concrete, ordered and reviewable by the BA.",
    ].join("\n");

    return {
      role,
      title: `${spec.titlePrefix} — ${request.title}`,
      brief,
      sortOrder: index,
      step: spec.step,
    };
  });
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// ---------------------------------------------------------------------------
// Fallbacks and normalization (pure)
// ---------------------------------------------------------------------------

export interface RoleOutput {
  output: string;
  model: string;
}

export type DeliveryTaskStatus = "drafted" | "changes" | "validated";

export interface NormalizedTeamTask extends TeamTaskDraft {
  output: string;
  model: string;
  status: DeliveryTaskStatus;
}

export interface ExistingTeamTask {
  role: string;
  status: string;
  output: string;
  model?: string | null;
}

/**
 * Deterministic replacement for an agent handoff. It is deliberately labelled
 * as a fallback and lists the still-required work: a fallback must never look
 * like an approved specialist output.
 */
export function buildFallbackOutput(draft: TeamTaskDraft, reason: string): string {
  const spec = TEAM_ROLE_SPECS[draft.role];
  return [
    `Fallback draft — the ${spec.label} agent did not run (${reason}).`,
    "",
    `Task: ${draft.title}`,
    "",
    "Work this handoff still owes:",
    ...spec.focus.map((f) => `- ${f}`),
    "",
    "This is a deterministic fallback, not agent output. The BA must review it, " +
      "request changes or re-run the team before the build starts. It is not validated.",
  ].join("\n");
}

/**
 * Merge the eight deterministic drafts with whatever each agent produced,
 * covering missing roles with a labelled fallback. Tasks the BA already
 * validated are kept — re-running the team never silently invalidates or
 * overwrites an approval.
 */
export function normalizeTeamTasks(
  drafts: TeamTaskDraft[],
  outputs: Partial<Record<DeliveryRole, RoleOutput>>,
  existing: ExistingTeamTask[] = []
): NormalizedTeamTask[] {
  const existingByRole = new Map(existing.map((t) => [t.role, t]));

  return [...drafts]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((draft) => {
      const prior = existingByRole.get(draft.role);
      if (prior?.status === "validated" && prior.output.trim()) {
        return {
          ...draft,
          output: prior.output,
          model: prior.model ?? "unknown",
          status: "validated" as const,
        };
      }
      const produced = outputs[draft.role];
      const output = produced?.output?.trim();
      if (output) {
        return {
          ...draft,
          output,
          model: produced?.model ?? "unknown",
          status: "drafted" as const,
        };
      }
      return {
        ...draft,
        output: buildFallbackOutput(draft, "no agent output recorded"),
        model: "fallback",
        status: "drafted" as const,
      };
    });
}

// ---------------------------------------------------------------------------
// Build gate (pure)
// ---------------------------------------------------------------------------

export interface TeamGateTask {
  role: string;
  status: string;
}

export interface TeamGateDecision {
  decision: string;
  validatedAt: Date | null;
}

export interface TeamGateResult {
  ready: boolean;
  missingRoles: DeliveryRole[];
  unvalidatedRoles: string[];
  reason: string;
}

/**
 * The single source of truth for "may the builder run?". All eight roles must
 * exist and be validated, and the product owner decision must be accepted as
 * NOW. Anything else keeps the request at team review.
 */
export function teamGateStatus(
  tasks: TeamGateTask[],
  decision: TeamGateDecision | null | undefined
): TeamGateResult {
  const present = new Set(tasks.map((t) => t.role));
  const missingRoles = TEAM_ROLES.filter((r) => !present.has(r));
  const unvalidatedRoles = TEAM_ROLES.filter((role) => {
    if (!present.has(role)) return false;
    return tasks.some((t) => t.role === role && t.status !== "validated");
  });

  if (missingRoles.length > 0) {
    return {
      ready: false,
      missingRoles,
      unvalidatedRoles,
      reason: `The delivery team is incomplete — missing ${missingRoles.join(", ")}. Builds stay blocked until every role has a task.`,
    };
  }
  if (unvalidatedRoles.length > 0) {
    return {
      ready: false,
      missingRoles,
      unvalidatedRoles,
      reason: `${unvalidatedRoles.length} specialist handoff(s) still need BA validation: ${unvalidatedRoles.join(", ")}.`,
    };
  }
  if (!decision || !decision.validatedAt) {
    return {
      ready: false,
      missingRoles,
      unvalidatedRoles,
      reason:
        "The product owner decision has not been accepted by the BA. Accept or override it before building.",
    };
  }
  if (decision.decision !== "NOW") {
    return {
      ready: false,
      missingRoles,
      unvalidatedRoles,
      reason: `The product owner decision is ${decision.decision}. Only a validated NOW decision can enter the build.`,
    };
  }
  return {
    ready: true,
    missingRoles,
    unvalidatedRoles,
    reason: "All eight handoffs are validated and the product owner decision is NOW.",
  };
}

const MAX_DELIVERY_NOTE_ONE = 1800;
const MAX_DELIVERY_NOTES = 9000;

/** Compile validated handoffs into the block the builder prompt receives. */
export function deliveryNotesFromTasks(
  tasks: { role: string; title: string; output: string }[]
): string {
  const parts: string[] = [];
  let used = 0;
  for (const task of tasks) {
    const output = truncate(task.output.trim(), MAX_DELIVERY_NOTE_ONE);
    if (!output) continue;
    const block = `## ${roleLabel(task.role)} — ${task.title}\n${output}`;
    if (used + block.length > MAX_DELIVERY_NOTES) break;
    parts.push(block);
    used += block.length;
  }
  return parts.join("\n\n");
}

// ---------------------------------------------------------------------------
// Product owner agent
// ---------------------------------------------------------------------------

export { PRODUCT_DECISIONS };
export type { ProductDecisionValue };

const PRODUCT_SYSTEM = `You are the product owner of a small software team. Triage the request
for the next sprint. Choose exactly one decision:
- NOW: valuable, low enough risk, and ready to build in this sprint.
- NEXT: worth doing, but after the current sprint or after a dependency lands.
- LATER: plausible someday, not worth planning now.
- NO: should not be built as described (wrong problem, harmful, or duplicate).

Weigh customer value, delivery risk and your confidence. Be decisive; do not
default to NOW out of politeness. Name concrete dependencies when they exist.

Reply with a single JSON object only, matching exactly this shape:
{
  "decision": "NOW" | "NEXT" | "LATER" | "NO",
  "rationale": string,        // 1-3 sentences of business reasoning
  "value": number,            // 1-5
  "risk": number,             // 1-5 (5 = highest risk)
  "confidence": number,       // 1-5
  "dependencies": string[]    // concrete blockers; can be empty
}`;

function clampScore(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(5, Math.max(1, Math.round(n)));
}

function parseProductDecision(
  json: Record<string, unknown>
): { decision: ProductDecisionValue; rationale: string; value: number | null; risk: number | null; confidence: number | null; dependencies: string[] } {
  const raw = String(json.decision ?? "").trim().toUpperCase();
  const decision = PRODUCT_DECISIONS.find((d) => d === raw);
  if (!decision) throw new Error(`Product owner returned an unknown decision: ${raw || "(empty)"}`);
  const dependencies = Array.isArray(json.dependencies)
    ? json.dependencies.map((d) => String(d).trim()).filter(Boolean)
    : [];
  return {
    decision,
    rationale: String(json.rationale ?? "").trim(),
    value: clampScore(json.value),
    risk: clampScore(json.risk),
    confidence: clampScore(json.confidence),
    dependencies,
  };
}

/**
 * Product owner triage. Persists (upserts) the decision and returns it.
 * Deterministic fallback: NOW, with a rationale that the BA must review — the
 * request then still needs explicit BA acceptance before any build.
 */
export async function runProductDecision(
  ctx: AgentContext,
  plan: PlanResult,
  brd: BrdResult
): Promise<ProductDecision> {
  const requestId = ctx.request.id;
  const existing = await db.productDecision.findUnique({ where: { requestId } });
  if (existing?.validatedAt) {
    await ctx.log("Product owner decision is already accepted — keeping it.");
    return existing;
  }

  const model = pickModel("product", ctx.modelRouting).model;
  const assets = await loadCompanyAssets(ctx.request.companyId);
  const assetContext = assetContextForKinds(PRODUCT_ASSET_KINDS, assets);
  const run = await db.agentRun.create({
    data: {
      requestId,
      role: "product",
      status: "running",
      step: "Triaging the request as NOW / NEXT / LATER / NO",
      model,
    },
  });

  let data: {
    decision: ProductDecisionValue;
    rationale: string;
    value: number | null;
    risk: number | null;
    confidence: number | null;
    dependencies: string[];
    model: string;
  };
  let runError: string | null = null;

  try {
    if (!features.ai || !aiReady()) {
      throw new Error("no AI provider is configured");
    }
    const json = await runAgentJson<Record<string, unknown>>({
      role: "product",
      routing: ctx.modelRouting ?? null,
      req: {
        system: PRODUCT_SYSTEM,
        user: [
          `Request type: ${ctx.request.type}`,
          `Title: ${ctx.request.title}`,
          "",
          "Description:",
          ctx.request.description,
          ctx.request.discoveryBrief?.trim()
            ? `\nConfirmed discovery brief:\n${ctx.request.discoveryBrief.trim()}`
            : "",
          "",
          "Approved BRD:",
          brd.narrative,
          "",
          "Acceptance criteria:",
          brd.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n") || "(none)",
          "",
          "Implementation plan:",
          plan.summary,
          ...plan.steps.map((s, i) => `${i + 1}. ${s}`),
          "",
          assetContext
            ? `Company brand/business assets:\n${assetContext}`
            : "No company assets are available.",
          "",
          "Team methodology:",
          ctx.methodology?.promptBlock ?? "(not configured)",
          "",
          ctx.repo ? `Target repository: ${ctx.repo}` : "",
          "",
          "Triage this request. Reply with the JSON object only.",
        ]
          .filter((line) => line !== "")
          .join("\n"),
        maxTokens: 700,
      },
    });
    const parsed = parseProductDecision(json);
    if (!parsed.rationale) throw new Error("Product owner returned no rationale");
    data = { ...parsed, model };
  } catch (err) {
    runError = (err as Error).message;
    data = {
      decision: "NOW",
      rationale:
        `Product triage is unavailable right now (${runError}). The BA must review this request ` +
        "and confirm whether it is NOW, NEXT, LATER or NO before it can be built.",
      value: null,
      risk: null,
      confidence: null,
      dependencies: [],
      model: "fallback",
    };
  }

  const persisted = {
    decision: data.decision,
    rationale: data.rationale,
    value: data.value,
    risk: data.risk,
    confidence: data.confidence,
    dependencies: JSON.stringify(data.dependencies),
    model: data.model,
    // A fresh recommendation invalidates any earlier BA acceptance.
    validatedById: null,
    validatedAt: null,
  };

  const row = await db.productDecision.upsert({
    where: { requestId },
    create: { requestId, ...persisted },
    update: persisted,
  });

  await db.agentRun.update({
    where: { id: run.id },
    data: { status: runError ? "error" : "done", finishedAt: new Date(), error: runError },
  });

  await ctx.log(
    `Product owner triaged this as ${data.decision} (${data.model}). Value ${data.value ?? "?"}/5, ` +
      `risk ${data.risk ?? "?"}/5, confidence ${data.confidence ?? "?"}/5.`,
    { decision: data.decision, rationale: data.rationale, model: data.model }
  );

  return row;
}

// ---------------------------------------------------------------------------
// Delivery team
// ---------------------------------------------------------------------------

const MAX_PRIOR_ONE = 900;
const MAX_PRIOR_TOTAL = 4000;

const TEAM_SYSTEM_BASE = `You are part of an experienced software delivery team writing a sprint handoff
for the team's business analyst (BA). Produce one concrete, reviewable specialist
document — not code, not a chat reply.

Rules:
- Ground every statement in the approved BRD, the plan, the company assets and
  the prior handoffs. Where something is unknown, say so and list it as an open
  question for the BA; never invent a design system, component, brand voice or
  backend that the context does not support.
- Follow the team methodology and company writing style.
- Use short markdown sections and bullets. No preamble, no closing small talk.
- Never claim the work is approved or validated; the BA decides that.`;

function buildRolePrompt(args: {
  ctx: AgentContext;
  draft: TeamTaskDraft;
  brd: BrdResult;
  plan: PlanResult;
  assetContext: string;
  prior: string;
}): { system: string; user: string } {
  const { ctx, draft, brd, plan, assetContext, prior } = args;
  const spec = TEAM_ROLE_SPECS[draft.role];

  const user = [
    `Request: ${ctx.request.title} (${ctx.request.type})`,
    "",
    "Approved BRD:",
    brd.narrative,
    "",
    "Acceptance criteria:",
    brd.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n") || "(none)",
    "",
    "Implementation plan:",
    plan.summary,
    ...plan.steps.map((s, i) => `${i + 1}. ${s}`),
    plan.files.length > 0 ? `Likely files or areas:\n${plan.files.map((f) => `- ${f}`).join("\n")}` : "",
    "",
    `Your task (${spec.label}): ${draft.title}`,
    draft.brief,
    "",
    assetContext
      ? `Company assets you must respect:\n${assetContext}`
      : "No company assets are available for this role — flag assumptions for the BA.",
    "",
    prior ? `Prior specialist handoffs in this sprint:\n${prior}` : "You are drafting first in this sprint.",
    "",
    "Team methodology:",
    ctx.methodology?.promptBlock ?? "(not configured)",
    "",
    "Company writing style:",
    ctx.writingStyle?.promptBlock ?? "(not configured)",
    "",
    `Write the ${spec.label.toLowerCase()} handoff now.`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  return { system: TEAM_SYSTEM_BASE, user };
}

/**
 * Run the eight specialist drafts (product decision first), persisting
 * `AgentRun` activity and one `DeliveryTask` per role.
 *
 * A role that fails — or the whole team when no AI provider is configured —
 * gets a labelled deterministic fallback task, never a validated one.
 */
export async function runDeliveryTeam(
  ctx: AgentContext,
  plan: PlanResult,
  brd: BrdResult
): Promise<DeliveryTask[]> {
  const requestId = ctx.request.id;

  // 1. Ensure a product decision exists before anyone drafts.
  await runProductDecision(ctx, plan, brd);

  // 2. BA sprint assignment (deterministic; the briefs carry the detail).
  const baRun = await db.agentRun.create({
    data: {
      requestId,
      role: "ba",
      status: "running",
      step: "Assigning the sprint across UX, copy, engineering, DevOps, QA, release and docs",
      model: pickModel("ba", ctx.modelRouting).model,
    },
  });

  const [existing, assets] = await Promise.all([
    db.deliveryTask.findMany({ where: { requestId } }),
    loadCompanyAssets(ctx.request.companyId),
  ]);
  const validatedRoles = new Set(
    existing.filter((t) => t.status === "validated" && t.output.trim()).map((t) => t.role)
  );

  const drafts = buildTaskBriefs(
    {
      title: ctx.request.title,
      description: ctx.request.description,
      designPrototypeUrl: ctx.request.designPrototypeUrl,
      discoveryBrief: ctx.request.discoveryBrief,
    },
    brd,
    plan
  );

  await db.agentRun.update({
    where: { id: baRun.id },
    data: {
      status: "done",
      finishedAt: new Date(),
    },
  });
  await ctx.log(
    `BA assigned the sprint to ${TEAM_ROLES.length} specialists.`,
    { roles: TEAM_ROLES }
  );

  // 3. Run each specialist sequentially so later roles can build on earlier
  //    handoffs. Failures are contained per role.
  const outputs: Partial<Record<DeliveryRole, RoleOutput>> = {};
  const priorParts: string[] = [];
  let priorChars = 0;

  for (const draft of drafts) {
    if (validatedRoles.has(draft.role)) {
      const kept = existing.find((t) => t.role === draft.role);
      if (kept) {
        priorParts.push(
          `### ${roleLabel(draft.role)}\n${truncate(kept.output.trim(), MAX_PRIOR_ONE)}`
        );
        priorChars += Math.min(kept.output.length, MAX_PRIOR_ONE);
      }
      await ctx.log(`Keeping the BA-validated ${roleLabel(draft.role)} handoff.`);
      continue;
    }

    const model = pickModel(draft.role, ctx.modelRouting).model;
    const run = await db.agentRun.create({
      data: {
        requestId,
        role: draft.role,
        status: "running",
        step: draft.step,
        model,
      },
    });

    let runError: string | null = null;
    try {
      if (!features.ai || !aiReady()) {
        throw new Error("no AI provider is configured");
      }
      const { system, user } = buildRolePrompt({
        ctx,
        draft,
        brd,
        plan,
        assetContext: buildAssetContext(draft.role, assets),
        prior: priorChars > 0 ? priorParts.join("\n\n") : "",
      });
      const text = (
        await runAgentText({
          role: draft.role,
          routing: ctx.modelRouting ?? null,
          req: { system, user, maxTokens: 1400 },
        })
      ).trim();
      if (!text) throw new Error("the model returned an empty handoff");
      outputs[draft.role] = { output: text, model };
    } catch (err) {
      runError = (err as Error).message;
      await ctx.log(
        `${roleLabel(draft.role)} agent failed (${runError}); deterministic fallback recorded — needs BA review.`,
        { role: draft.role, error: runError }
      );
    }

    await db.agentRun.update({
      where: { id: run.id },
      data: { status: runError ? "error" : "done", finishedAt: new Date(), error: runError },
    });

    const produced = outputs[draft.role];
    if (produced && priorChars < MAX_PRIOR_TOTAL) {
      priorParts.push(
        `### ${roleLabel(draft.role)}\n${truncate(produced.output, MAX_PRIOR_ONE)}`
      );
      priorChars += Math.min(produced.output.length, MAX_PRIOR_ONE);
    }
  }

  // 4. Normalize (fill any gap with a labelled fallback) and persist one task
  //    per role. Status is always "drafted" unless the BA already validated it.
  const normalized = normalizeTeamTasks(drafts, outputs, existing);
  for (const task of normalized) {
    await db.deliveryTask.upsert({
      where: { requestId_role: { requestId, role: task.role } },
      create: {
        requestId,
        role: task.role,
        title: task.title,
        brief: task.brief,
        output: task.output,
        status: task.status,
        sortOrder: task.sortOrder,
        model: task.model,
      },
      update: {
        title: task.title,
        brief: task.brief,
        output: task.output,
        status: task.status,
        sortOrder: task.sortOrder,
        model: task.model,
      },
    });
    await ctx.log(`${roleLabel(task.role)} handoff ${task.status} (${task.model}).`, {
      role: task.role,
      model: task.model,
      fallback: task.model === "fallback",
    });
  }

  const tasks = await db.deliveryTask.findMany({
    where: { requestId },
    orderBy: { sortOrder: "asc" },
  });
  await ctx.log(
    `Delivery team finished: ${tasks.length} handoff(s) ready for BA validation.`,
    { roles: tasks.map((t) => t.role) }
  );
  return tasks;
}
