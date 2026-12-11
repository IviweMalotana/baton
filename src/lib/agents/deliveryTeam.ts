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
 * After the BRD is approved, MyLittleBA runs a small sprint rather than jumping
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

/**
 * One specialist task. A role owns one or more of these, and each task names the
 * sibling tasks it depends on. `TEAM_TASK_SPECS` is already in dependency order,
 * so the team can run top to bottom and later tasks can read earlier handoffs.
 */
export interface TeamTaskSpec {
  /** Stable key within a request; also the dependency reference. */
  key: string;
  role: DeliveryRole;
  /** Human task title, shown with the request title and in dependency lists. */
  title: string;
  /** AgentRun step label for the live activity feed. */
  step: string;
  /** What this task's handoff must cover. */
  focus: string[];
  /** Sibling task keys that must be drafted and validated first. */
  dependsOn: string[];
}

export const TEAM_TASK_SPECS: TeamTaskSpec[] = [
  {
    key: "ux-flow",
    role: "ux",
    title: "UX flow and states",
    step: "Mapping the user flow and every screen state",
    focus: [
      "The end-to-end user flow from entry point to the success state",
      "Screens and layout at desktop and mobile widths",
      "Loading, empty, error and permission states",
      "Accessibility notes (focus order, labels, contrast)",
      "Open questions for the BA",
    ],
    dependsOn: [],
  },
  {
    key: "ux-components",
    role: "ux",
    title: "Components and design-system assets",
    step: "Selecting components and design-system assets to reuse",
    focus: [
      "Existing components and design-system assets to reuse, named exactly",
      "Anatomy and variants for anything that must be added",
      "Spacing, typography and colour usage from the company design rules",
      "Prototype or screenshot references that anchor the design",
      "Anything the design rules forbid",
    ],
    dependsOn: ["ux-flow"],
  },
  {
    key: "copy-ui",
    role: "copy",
    title: "Interface copy",
    step: "Writing interface labels and state copy",
    focus: [
      "Every new or changed label, heading, button and helper text per screen",
      "Empty, loading, error, permission and success copy",
      "Terminology and tone per the company copy rules",
      "Character limits, truncation and localisation risks",
      "Copy that the BRD implies but does not spell out",
    ],
    dependsOn: ["ux-flow"],
  },
  {
    key: "copy-release-help",
    role: "copy",
    title: "Release and help-article language",
    step: "Setting the release-note and help-article language",
    focus: [
      "Customer-facing language for the release note",
      "Help-article voice, title style and terms of address",
      "Preferred terms and banned words from the copy rules",
      "Support macro wording for questions this change will create",
      "Claims the team must not make",
    ],
    dependsOn: ["copy-ui"],
  },
  {
    key: "backend-data",
    role: "backend",
    title: "Data model and migration",
    step: "Drafting the data model and migration plan",
    focus: [
      "Schema changes, if any, with field types and defaults",
      "Migration and backfill for existing rows",
      "Constraints, indexes and integrity rules",
      "How the migration rolls back safely",
      "Data that must not be logged or exposed",
    ],
    dependsOn: [],
  },
  {
    key: "backend-api",
    role: "backend",
    title: "API, permissions and failure modes",
    step: "Drafting the API contract, permissions and failure modes",
    focus: [
      "Route/API contracts, request and response shapes",
      "Validation and rejection rules",
      "Permissions and company/tenant scoping",
      "Idempotency, retries and error taxonomy",
      "Backend test notes",
    ],
    dependsOn: ["backend-data"],
  },
  {
    key: "frontend-ui",
    role: "frontend",
    title: "Frontend components and state",
    step: "Drafting the frontend component and state plan",
    focus: [
      "Components to add or change, and the files they live in",
      "Client and server state handling",
      "Form validation, loading and disabled states",
      "Responsive behaviour and breakpoints",
      "Component/unit test notes",
    ],
    dependsOn: ["ux-components", "copy-ui"],
  },
  {
    key: "frontend-integration",
    role: "frontend",
    title: "Frontend integration and error handling",
    step: "Drafting the frontend integration and error handling",
    focus: [
      "How the UI calls the API and what it sends back",
      "Retry, timeout and partial-failure behaviour",
      "Optimistic or cached state, if used",
      "Whether a feature flag or staged rollout is needed",
      "End-to-end test notes for the wired flow",
    ],
    dependsOn: ["frontend-ui", "backend-api"],
  },
  {
    key: "devops-release",
    role: "devops",
    title: "Deploy, observability and rollback",
    step: "Drafting the deploy, observability and rollback plan",
    focus: [
      "Deploy path and environment variables",
      "Secrets to add or rotate (names only, never values)",
      "Observability: logs, metrics and alerts",
      "Rollback plan and runbook steps",
      "Work only a human or an MCP tool can action",
    ],
    dependsOn: ["backend-api"],
  },
  {
    key: "qa-plan",
    role: "qa",
    title: "Test plan and traceability",
    step: "Writing the test plan and acceptance traceability",
    focus: [
      "A test per acceptance criterion",
      "A traceability table (criterion → test)",
      "Test data and environment needs",
      "Regression risk areas",
      "Automation candidates",
    ],
    dependsOn: ["frontend-ui", "backend-api"],
  },
  {
    key: "qa-edge",
    role: "qa",
    title: "Edge cases and exploratory charters",
    step: "Exploring edge cases and automation candidates",
    focus: [
      "Boundary, empty, limit and concurrency cases",
      "Permission and tenant-crossing attempts",
      "Network failure and slow-response behaviour",
      "Time zone, currency and localisation cases",
      "Exploratory charters and automation candidates",
    ],
    dependsOn: ["qa-plan"],
  },
  {
    key: "release-notes",
    role: "release",
    title: "Release notes",
    step: "Drafting customer, technical and internal release notes",
    focus: [
      "A customer-facing release note",
      "A technical note for engineers and support",
      "An internal note covering rollout, risks and dependencies",
      "Follow-ups the team still owes",
    ],
    dependsOn: ["qa-edge", "copy-release-help"],
  },
  {
    key: "docs-help",
    role: "docs",
    title: "Help article",
    step: "Drafting the help article",
    focus: [
      "Help-article title and audience",
      "Step-by-step instructions",
      "FAQs",
      "Screenshots or assets needed",
      "Where the article should live in the help centre",
    ],
    dependsOn: ["copy-release-help", "qa-plan"],
  },
];

/** The task spec for a key, or undefined for a legacy/unknown key. */
export function taskSpec(key: string | null | undefined): TeamTaskSpec | undefined {
  return TEAM_TASK_SPECS.find((spec) => spec.key === key);
}

/** Parse a `dependsOn` JSON column, tolerating legacy empty values. */
export function parseDependsOn(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.map((item) => String(item).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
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
  key: string;
  role: DeliveryRole;
  title: string;
  brief: string;
  focus: string[];
  dependsOn: string[];
  sortOrder: number;
  step: string;
}

const MAX_BRIEF_DESCRIPTION = 1200;
const MAX_BRIEF_NARRATIVE = 1800;

/**
 * Build one deterministic assignment per specialist task from the approved BRD
 * and the implementation plan. The brief is what the BA reviews alongside the
 * agent's output, so it names the work explicitly instead of saying
 * "do the feature", and it names the sibling handoffs this task depends on.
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

  return TEAM_TASK_SPECS.map((spec, index) => {
    const roleSpec = TEAM_ROLE_SPECS[spec.role];
    const dependencyLines = spec.dependsOn.map((key) => {
      const dependency = taskSpec(key);
      return dependency
        ? `- ${dependency.title} (${dependency.key}) — read that handoff before drafting`
        : `- ${key}`;
    });

    const brief = [
      "## Assignment",
      `You are the ${roleSpec.label}. Produce one handoff task: "${spec.title}".`,
      "",
      "## What this handoff must cover",
      ...spec.focus.map((f) => `- ${f}`),
      "",
      ...(dependencyLines.length > 0
        ? ["## Depends on", ...dependencyLines, ""]
        : []),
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
      key: spec.key,
      role: spec.role,
      title: `${spec.title} — ${request.title}`,
      brief,
      focus: spec.focus,
      dependsOn: spec.dependsOn,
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
  key?: string | null;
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
    ...draft.focus.map((f) => `- ${f}`),
    "",
    "This is a deterministic fallback, not agent output. The BA must review it, " +
      "request changes or re-run the team before the build starts. It is not validated.",
  ].join("\n");
}

/**
 * Merge the deterministic drafts with whatever each task's agent produced,
 * covering missing tasks with a labelled fallback. Tasks the BA already
 * validated are kept by key — re-running the team never silently invalidates or
 * overwrites an approval. Legacy rows without a key are matched by role.
 */
export function normalizeTeamTasks(
  drafts: TeamTaskDraft[],
  outputs: Record<string, RoleOutput> = {},
  existing: ExistingTeamTask[] = [],
  /**
   * Keys whose existing draft output should be kept as-is because this run was
   * only re-drafting specific tasks (for example a BA change request).
   */
  preserve: Set<string> = new Set()
): NormalizedTeamTask[] {
  const existingByKey = new Map(
    existing.filter((task) => task.key).map((task) => [task.key as string, task])
  );
  const legacyByRole = new Map(
    existing.filter((task) => !task.key).map((task) => [task.role, task])
  );
  // A keyless legacy row can only stand in for its role's first task.
  const firstKeyByRole = new Map<string, string>();
  for (const spec of TEAM_TASK_SPECS) {
    if (!firstKeyByRole.has(spec.role)) firstKeyByRole.set(spec.role, spec.key);
  }

  return [...drafts]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((draft) => {
      const legacy =
        firstKeyByRole.get(draft.role) === draft.key
          ? legacyByRole.get(draft.role)
          : undefined;
      const prior = existingByKey.get(draft.key) ?? legacy;
      if (prior?.status === "validated" && prior.output.trim()) {
        return {
          ...draft,
          output: prior.output,
          model: prior.model ?? "unknown",
          status: "validated" as const,
        };
      }
      if (preserve.has(draft.key) && prior?.output.trim()) {
        return {
          ...draft,
          output: prior.output,
          model: prior.model ?? "unknown",
          status: (prior.status === "changes" ? "changes" : "drafted") as DeliveryTaskStatus,
        };
      }
      const produced = outputs[draft.key];
      const output = produced?.output?.trim();
      if (output) {
        return {
          ...draft,
          output,
          model: produced.model ?? "unknown",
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
  key?: string | null;
  role: string;
  title?: string | null;
  status: string;
}

export interface TeamGateDecision {
  decision: string;
  validatedAt: Date | null;
}

export interface TeamGateResult {
  ready: boolean;
  /** Spec keys with no task row at all. */
  missingKeys: string[];
  /** Spec keys whose task exists but is not validated. */
  unvalidatedKeys: string[];
  /** Role-level summary kept for logs: roles with unfinished work. */
  unvalidatedRoles: string[];
  reason: string;
}

function taskKeyForSpec(task: TeamGateTask): string {
  if (task.key) return task.key;
  // Legacy rows predate task keys: attribute them to the role's first task.
  return TEAM_TASK_SPECS.find((spec) => spec.role === task.role)?.key ?? task.role;
}

function labelForKeys(keys: string[]): string {
  return keys
    .map((key) => TEAM_TASK_SPECS.find((spec) => spec.key === key)?.title ?? key)
    .join(", ");
}

/**
 * The single source of truth for "may the builder run?". Every specialist task
 * must exist and be validated, and the product owner decision must be accepted
 * as NOW. Anything else keeps the request at team review.
 */
export function teamGateStatus(
  tasks: TeamGateTask[],
  decision: TeamGateDecision | null | undefined
): TeamGateResult {
  const byKey = new Map<string, TeamGateTask>();
  for (const task of tasks) {
    const key = taskKeyForSpec(task);
    if (!byKey.has(key)) byKey.set(key, task);
  }

  const missingKeys = TEAM_TASK_SPECS.filter((spec) => !byKey.has(spec.key)).map(
    (spec) => spec.key
  );
  const unvalidatedKeys = TEAM_TASK_SPECS.filter((spec) => {
    const task = byKey.get(spec.key);
    return Boolean(task) && task!.status !== "validated";
  }).map((spec) => spec.key);
  const unvalidatedRoles = Array.from(
    new Set(
      unvalidatedKeys
        .map((key) => TEAM_TASK_SPECS.find((spec) => spec.key === key)?.role)
        .filter((role): role is DeliveryRole => Boolean(role))
    )
  );

  if (missingKeys.length > 0) {
    return {
      ready: false,
      missingKeys,
      unvalidatedKeys,
      unvalidatedRoles,
      reason: `The delivery team is incomplete — ${missingKeys.length} task(s) have not been drafted: ${labelForKeys(
        missingKeys
      )}. Builds stay blocked until every task exists.`,
    };
  }
  if (unvalidatedKeys.length > 0) {
    return {
      ready: false,
      missingKeys,
      unvalidatedKeys,
      unvalidatedRoles,
      reason: `${unvalidatedKeys.length} handoff(s) still need BA validation: ${labelForKeys(
        unvalidatedKeys
      )}.`,
    };
  }
  if (!decision || !decision.validatedAt) {
    return {
      ready: false,
      missingKeys,
      unvalidatedKeys,
      unvalidatedRoles,
      reason:
        "The product owner decision has not been accepted by the BA. Accept or override it before building.",
    };
  }
  if (decision.decision !== "NOW") {
    return {
      ready: false,
      missingKeys,
      unvalidatedKeys,
      unvalidatedRoles,
      reason: `The product owner decision is ${decision.decision}. Only a validated NOW decision can enter the build.`,
    };
  }
  return {
    ready: true,
    missingKeys,
    unvalidatedKeys,
    unvalidatedRoles,
    reason: `All ${TEAM_TASK_SPECS.length} handoffs are validated and the product owner decision is NOW.`,
  };
}

/**
 * Which dependencies still block a task? Used by the BA actions and the review
 * UI so a task is never validated before the work it builds on.
 */
export function blockingDependencies(
  task: { key?: string | null; dependsOn?: string | null },
  tasks: { key?: string | null; title: string; status: string }[]
): { key: string; title: string }[] {
  const byKey = new Map(
    tasks.filter((row) => row.key).map((row) => [row.key as string, row])
  );
  return parseDependsOn(task.dependsOn).flatMap((key) => {
    const dependency = byKey.get(key);
    if (!dependency) {
      return [{ key, title: taskSpec(key)?.title ?? key }];
    }
    if (dependency.status === "validated") return [];
    return [{ key, title: dependency.title }];
  });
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
  brd: BrdResult,
  options: { redoKeys?: string[] } = {}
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
      step: `Assigning ${TEAM_TASK_SPECS.length} sprint tasks across UX, copy, engineering, DevOps, QA, release and docs`,
      model: pickModel("ba", ctx.modelRouting).model,
    },
  });

  // Legacy rows predate task keys. Keep an approved handoff by mapping it onto
  // the first task for its role; drop stale drafts so they cannot duplicate.
  const legacy = await db.deliveryTask.findMany({
    where: { requestId, key: "" },
  });
  for (const row of legacy) {
    const target = TEAM_TASK_SPECS.find((spec) => spec.role === row.role);
    if (row.status === "validated" && target) {
      await db.deliveryTask
        .update({
          where: { id: row.id },
          data: { key: target.key, dependsOn: JSON.stringify(target.dependsOn) },
        })
        .catch(() => undefined);
    } else {
      await db.deliveryTask.delete({ where: { id: row.id } });
    }
  }

  const [existing, assets] = await Promise.all([
    db.deliveryTask.findMany({ where: { requestId }, orderBy: { sortOrder: "asc" } }),
    loadCompanyAssets(ctx.request.companyId),
  ]);
  const validatedKeys = new Set(
    existing
      .filter((task) => task.key && task.status === "validated" && task.output.trim())
      .map((task) => task.key)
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
    `BA assigned ${drafts.length} sprint tasks across ${TEAM_ROLES.length} specialists.`,
    { roles: TEAM_ROLES, tasks: drafts.map((draft) => draft.key) }
  );

  // 3. Run each task sequentially in dependency order so every handoff can read
  //    the work it depends on. Failures are contained per task. A targeted
  //    re-draft skips tasks that already have a draft.
  const outputs: Record<string, RoleOutput> = {};
  const redo = options.redoKeys ? new Set(options.redoKeys) : null;

  for (const draft of drafts) {
    if (validatedKeys.has(draft.key)) {
      await ctx.log(`Keeping the BA-validated ${draft.title} handoff.`, {
        key: draft.key,
      });
      continue;
    }

    const priorRow = existing.find((task) => task.key === draft.key);
    if (redo && !redo.has(draft.key) && priorRow?.output.trim()) {
      await ctx.log(`Keeping the existing ${draft.title} draft.`, { key: draft.key });
      continue;
    }

    const prior = dependencyContext(draft, outputs, existing);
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
        prior,
      });
      const text = (
        await runAgentText({
          role: draft.role,
          routing: ctx.modelRouting ?? null,
          req: { system, user, maxTokens: 2200 },
        })
      ).trim();
      if (!text) throw new Error("the model returned an empty handoff");
      outputs[draft.key] = { output: text, model };
    } catch (err) {
      runError = (err as Error).message;
      await ctx.log(
        `${draft.title} agent failed (${runError}); deterministic fallback recorded — needs BA review.`,
        { key: draft.key, role: draft.role, error: runError }
      );
    }

    await db.agentRun.update({
      where: { id: run.id },
      data: { status: runError ? "error" : "done", finishedAt: new Date(), error: runError },
    });
  }

  // 4. Normalize (fill any gap with a labelled fallback) and persist one task
  //    per spec key. Status is always "drafted" unless the BA already validated it.
  const preserved = new Set(
    existing
      .filter((task) => task.key && task.output.trim() && !outputs[task.key])
      .map((task) => task.key as string)
  );
  const normalized = normalizeTeamTasks(drafts, outputs, existing, preserved);
  const keepKeys = new Set(drafts.map((draft) => draft.key));

  for (const task of normalized) {
    await db.deliveryTask.upsert({
      where: {
        requestId_role_key: {
          requestId,
          role: task.role,
          key: task.key,
        },
      },
      create: {
        requestId,
        role: task.role,
        key: task.key,
        title: task.title,
        brief: task.brief,
        output: task.output,
        status: task.status,
        sortOrder: task.sortOrder,
        dependsOn: JSON.stringify(task.dependsOn),
        model: task.model,
      },
      update: {
        title: task.title,
        brief: task.brief,
        output: task.output,
        status: task.status,
        sortOrder: task.sortOrder,
        dependsOn: JSON.stringify(task.dependsOn),
        model: task.model,
      },
    });
    await ctx.log(`${task.title} handoff ${task.status} (${task.model}).`, {
      key: task.key,
      role: task.role,
      model: task.model,
      fallback: task.model === "fallback",
    });
  }

  // Stale drafts from an older task set are removed; validated rows are kept.
  await db.deliveryTask.deleteMany({
    where: {
      requestId,
      key: { notIn: [...keepKeys] },
      status: { not: "validated" },
    },
  });

  const tasks = await db.deliveryTask.findMany({
    where: { requestId },
    orderBy: { sortOrder: "asc" },
  });
  await ctx.log(
    `Delivery team finished: ${tasks.length} handoff task(s) ready for BA validation.`,
    { tasks: tasks.map((t) => t.key || t.role) }
  );
  return tasks;
}

/**
 * The dependency handoffs for one task, preferring freshly produced output and
 * falling back to already-validated rows. Capped so prompts stay bounded.
 */
function dependencyContext(
  draft: TeamTaskDraft,
  outputs: Record<string, RoleOutput>,
  existing: { key: string; output: string; status: string }[]
): string {
  const parts: string[] = [];
  let used = 0;

  for (const key of draft.dependsOn) {
    if (used >= MAX_PRIOR_TOTAL) break;
    const fresh = outputs[key];
    const kept = existing.find((task) => task.key === key && task.status === "validated");
    const output = fresh?.output?.trim() || kept?.output?.trim();
    if (!output) continue;
    const dependency = taskSpec(key);
    const block = `### ${dependency?.title ?? key} (${key})\n${truncate(output, MAX_PRIOR_ONE)}`;
    parts.push(block);
    used += Math.min(output.length, MAX_PRIOR_ONE);
  }

  return parts.join("\n\n");
}
