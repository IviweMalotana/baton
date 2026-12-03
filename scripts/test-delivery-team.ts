/**
 * Unit test for the delivery-team engine's PURE logic — the role list,
 * deterministic task briefs, company-asset filtering/context, fallback outputs,
 * normalization, the build gate and the builder's delivery-notes block.
 * No database, no network.
 *
 * Verifies:
 *   1. All eight specialist roles exist and every one has a task brief.
 *   2. Briefs carry the BRD, plan, prototype and DevOps notes, and each role's
 *      brief names the work that role owns (states, migration, rollback, ...).
 *   3. Assets are filtered per role and only active/known kinds are injected;
 *      long content is truncated.
 *   4. A missing/failed agent produces a labelled deterministic fallback, and a
 *      validated handoff is never overwritten by a re-run.
 *   5. The build gate refuses a partial, unvalidated or non-NOW team.
 *   6. Delivery notes for the builder are role-labelled and capped.
 *
 * Run: npx tsx scripts/test-delivery-team.ts
 */

import {
  ASSET_KINDS_BY_ROLE,
  PRODUCT_ASSET_KINDS,
  PRODUCT_DECISIONS,
  TEAM_ROLES,
  TEAM_ROLE_SPECS,
  assetContextForKinds,
  buildAssetContext,
  buildFallbackOutput,
  buildTaskBriefs,
  deliveryNotesFromTasks,
  filterAssetsForRole,
  normalizeTeamTasks,
  roleLabel,
  teamGateStatus,
  type AssetLike,
  type DeliveryRole,
  type ExistingTeamTask,
  type RoleOutput,
  type TeamTaskDraft,
} from "../src/lib/agents/deliveryTeam";
import type { BrdResult, PlanResult } from "../src/lib/agents/types";
import type { TaskBriefInput } from "../src/lib/agents/deliveryTeam";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const request: TaskBriefInput = {
  title: "Add CSV export to orders",
  description: "Let stakeholders export the orders list as a CSV file.",
  designPrototypeUrl: "https://figma.com/file/export-flow",
  discoveryBrief: "Support exports month-end order data for finance.",
};

const brd: BrdResult = {
  narrative: "Stakeholders need to export the orders list as CSV for finance.",
  gherkin: "Feature: CSV export",
  acceptanceCriteria: [
    "An export button appears on the orders list.",
    "The CSV contains every visible column.",
    "Only company members can export.",
  ],
  devOpsNotes: ["Add ORDERS_EXPORT_BUCKET to the Railway service."],
  model: "test-model",
};

const plan: PlanResult = {
  summary: "Add an export route and a button on the orders table.",
  steps: ["Add GET /api/orders/export", "Add an export button with loading state"],
  files: ["src/app/api/orders/export/route.ts", "src/components/OrdersTable.tsx"],
};

const assets: AssetLike[] = [
  { kind: "prototype", title: "Export flow v2", content: "Click export, then download.", url: "https://figma.com/file/export-flow", status: "active" },
  { kind: "screenshot", title: "Orders table today", content: "Table has a toolbar.", status: "active" },
  { kind: "component", title: "Button", content: "Use <Button variant=\"secondary\">.", status: "active" },
  { kind: "design-rule", title: "No nested cards", content: "Cards never nest.", status: "active" },
  { kind: "copy-rule", title: "Say customer", content: "Use 'customer', never 'user'.", status: "active" },
  { kind: "brand", title: "Brand book", content: "Primary colour is Baton blue.", status: "active" },
  { kind: "document", title: "Finance policy", content: "Exports must be auditable.", status: "active" },
  { kind: "other", title: "Old wiki", content: "Legacy export notes.", status: "active" },
  { kind: "design-rule", title: "Archived rule", content: "Should not appear.", status: "archived" },
];

function main() {
  console.log("delivery team — pure logic\n");

  // ---------------------------------------------------------------- roles
  console.log("roles");
  check("exactly eight specialist roles", TEAM_ROLES.length === 8, `${TEAM_ROLES.length}`);
  check("roles are unique", new Set(TEAM_ROLES).size === TEAM_ROLES.length);
  check(
    "roles are ux/copy/frontend/backend/devops/qa/release/docs",
    JSON.stringify(TEAM_ROLES) ===
      JSON.stringify(["ux", "copy", "frontend", "backend", "devops", "qa", "release", "docs"]),
    JSON.stringify(TEAM_ROLES)
  );
  check(
    "every role has a label, step, title prefix and at least three focus points",
    TEAM_ROLES.every((role) => {
      const spec = TEAM_ROLE_SPECS[role];
      return (
        Boolean(spec.label) &&
        Boolean(spec.step) &&
        Boolean(spec.titlePrefix) &&
        spec.focus.length >= 3
      );
    })
  );
  check("roleLabel maps a known role", roleLabel("ux") === "UX designer");
  check("roleLabel passes through an unknown role", roleLabel("legal") === "legal");
  check(
    "the four product decisions are NOW/NEXT/LATER/NO",
    JSON.stringify([...PRODUCT_DECISIONS]) === JSON.stringify(["NOW", "NEXT", "LATER", "NO"])
  );

  // ---------------------------------------------------------------- briefs
  console.log("\nbuildTaskBriefs");
  const drafts = buildTaskBriefs(request, brd, plan);
  check("one brief per specialist role", drafts.length === TEAM_ROLES.length, `${drafts.length}`);
  check(
    "briefs keep the canonical role order and sortOrder",
    drafts.every((d, i) => d.role === TEAM_ROLES[i] && d.sortOrder === i)
  );
  check(
    "every title names the request",
    drafts.every((d) => d.title.includes(request.title)),
    drafts.map((d) => d.title).join(" | ")
  );
  check(
    "every brief carries the request, BRD and plan",
    drafts.every(
      (d) =>
        d.brief.includes(request.description) &&
        d.brief.includes(brd.narrative) &&
        d.brief.includes(plan.summary)
    )
  );
  check(
    "every brief carries every acceptance criterion",
    drafts.every((d) => brd.acceptanceCriteria.every((c) => d.brief.includes(c)))
  );
  check(
    "every brief carries the plan steps and likely files",
    drafts.every(
      (d) => plan.steps.every((s) => d.brief.includes(s)) && plan.files.every((f) => d.brief.includes(f))
    )
  );
  check(
    "the prototype URL reaches the briefs",
    drafts.every((d) => d.brief.includes("https://figma.com/file/export-flow"))
  );
  check(
    "devops notes reach the briefs",
    drafts.every((d) => d.brief.includes("ORDERS_EXPORT_BUCKET"))
  );

  const briefOf = (role: DeliveryRole) => drafts.find((d) => d.role === role)!.brief;
  check("UX brief covers flow, states and components", /user flow/i.test(briefOf("ux")) && /error/i.test(briefOf("ux")) && /reuse/i.test(briefOf("ux")));
  check("copy brief covers UI, release and help language", /UI label/i.test(briefOf("copy")) && /release-note/i.test(briefOf("copy")) && /help-article/i.test(briefOf("copy")));
  check("frontend brief covers components, state and accessibility", /components/i.test(briefOf("frontend")) && /state/i.test(briefOf("frontend")) && /accessibility/i.test(briefOf("frontend")));
  check("backend brief covers data, API, security and migration", /data model/i.test(briefOf("backend")) && /API/i.test(briefOf("backend")) && /scoping/i.test(briefOf("backend")) && /migration/i.test(briefOf("backend")));
  check("devops brief covers deploy, env, observability and rollback", /deploy path/i.test(briefOf("devops")) && /environment variables/i.test(briefOf("devops")) && /observability/i.test(briefOf("devops")) && /rollback/i.test(briefOf("devops")));
  check("QA brief covers test plan, edge cases and traceability", /test per acceptance criterion/i.test(briefOf("qa")) && /edge cases/i.test(briefOf("qa")) && /traceability/i.test(briefOf("qa")));
  check("release brief covers customer and technical notes", /customer-facing/i.test(briefOf("release")) && /technical note/i.test(briefOf("release")) && /internal note/i.test(briefOf("release")));
  check("docs brief covers article, steps and FAQs", /help-article title/i.test(briefOf("docs")) && /step-by-step/i.test(briefOf("docs")) && /FAQ/i.test(briefOf("docs")));

  // ---------------------------------------------------------------- assets
  console.log("\nassets");
  const uxAssets = filterAssetsForRole("ux", assets);
  check(
    "UX reads prototype/screenshot/component/design-rule/brand only",
    JSON.stringify(uxAssets.map((a) => a.kind)) ===
      JSON.stringify(["prototype", "screenshot", "component", "design-rule", "brand"]),
    JSON.stringify(uxAssets.map((a) => a.kind))
  );
  const copyAssets = filterAssetsForRole("copy", assets);
  check(
    "copy reads copy-rule/brand/prototype only",
    JSON.stringify(copyAssets.map((a) => a.kind)) === JSON.stringify(["prototype", "copy-rule", "brand"]),
    JSON.stringify(copyAssets.map((a) => a.kind))
  );
  const backendAssets = filterAssetsForRole("backend", assets);
  check(
    "backend reads document/other only",
    JSON.stringify(backendAssets.map((a) => a.kind)) === JSON.stringify(["document", "other"]),
    JSON.stringify(backendAssets.map((a) => a.kind))
  );
  const releaseAssets = filterAssetsForRole("release", assets);
  check(
    "release reads copy-rule/brand only",
    JSON.stringify(releaseAssets.map((a) => a.kind)) === JSON.stringify(["copy-rule", "brand"]),
    JSON.stringify(releaseAssets.map((a) => a.kind))
  );
  check(
    "archived assets are never injected",
    [...uxAssets, ...copyAssets, ...backendAssets, ...releaseAssets].every((a) => a.status !== "archived")
  );
  check(
    "product owner reads brand/document/other only",
    JSON.stringify(assetContextForKinds(PRODUCT_ASSET_KINDS, assets).match(/--- \[([a-z-]+)\]/g)) ===
      JSON.stringify(["--- [brand]", "--- [document]", "--- [other]"]),
    assetContextForKinds(PRODUCT_ASSET_KINDS, assets)
  );

  const uxContext = buildAssetContext("ux", assets);
  check("asset context names the title and url", uxContext.includes("Export flow v2") && uxContext.includes("https://figma.com/file/export-flow"));
  check("asset context includes the rule text", uxContext.includes("Cards never nest."));
  check("devops gets no design assets", buildAssetContext("devops", assets).includes("Finance policy") && !buildAssetContext("devops", assets).includes("Cards never nest."));
  check("empty asset list yields an empty context", buildAssetContext("ux", []) === "");

  const longAsset: AssetLike[] = [
    { kind: "design-rule", title: "Long rule", content: "x".repeat(5000), status: "active" },
  ];
  const longContext = buildAssetContext("frontend", longAsset);
  check("long asset content is truncated", longContext.length < 1600, `${longContext.length}`);
  check("truncation is visible", longContext.endsWith("…"));

  // ------------------------------------------------------------ fallbacks
  console.log("\nfallbacks and normalization");
  const uxDraft = drafts[0];
  const fallback = buildFallbackOutput(uxDraft, "no AI provider is configured");
  check("fallback is labelled as a fallback", fallback.startsWith("Fallback draft"));
  check("fallback names the role and the reason", fallback.includes("UX designer") && fallback.includes("no AI provider is configured"));
  check("fallback lists the work still owed", fallback.includes("Loading, empty, error and permission states"));
  check("fallback says it is not validated", /not validated/i.test(fallback));

  const partialOutputs: Partial<Record<DeliveryRole, RoleOutput>> = {};
  for (const role of TEAM_ROLES.slice(0, 7)) {
    partialOutputs[role] = { output: `${role} handoff`, model: "test-model" };
  }
  const normalized = normalizeTeamTasks(drafts, partialOutputs);
  check("normalization returns one task per role", normalized.length === TEAM_ROLES.length);
  check(
    "provided outputs are kept with their model",
    normalized.filter((t) => t.role !== "docs").every((t) => t.output === `${t.role} handoff` && t.model === "test-model")
  );
  const docsTask = normalized.find((t) => t.role === "docs")!;
  check("a missing output becomes a labelled fallback", docsTask.model === "fallback" && docsTask.output.startsWith("Fallback draft"));
  check("fallbacks stay drafted, never validated", normalized.every((t) => t.status === "drafted"));
  check("normalization sorts by sortOrder", normalized.every((t, i) => t.sortOrder === i));

  const existing: ExistingTeamTask[] = [
    { role: "ux", status: "validated", output: "BA-approved UX handoff", model: "approved-model" },
    { role: "copy", status: "changes", output: "old copy draft", model: "old-model" },
  ];
  const rerun = normalizeTeamTasks(drafts, { copy: { output: "new copy draft", model: "new-model" } }, existing);
  const keptUx = rerun.find((t) => t.role === "ux")!;
  const redraftedCopy = rerun.find((t) => t.role === "copy")!;
  check("a validated handoff is never overwritten", keptUx.output === "BA-approved UX handoff" && keptUx.status === "validated");
  check("a changes-requested handoff can be re-drafted", redraftedCopy.output === "new copy draft" && redraftedCopy.status === "drafted");

  // ---------------------------------------------------------------- gate
  console.log("\nteamGateStatus");
  const allDrafted = TEAM_ROLES.map((role) => ({ role, status: "drafted" }));
  const allValidated = TEAM_ROLES.map((role) => ({ role, status: "validated" }));
  const validatedNow = { decision: "NOW", validatedAt: new Date() };

  check("empty team is not ready", !teamGateStatus([], validatedNow).ready);
  check(
    "missing roles are named",
    teamGateStatus([{ role: "ux", status: "validated" }], validatedNow).missingRoles.length === 7
  );
  check("drafted tasks block the build", !teamGateStatus(allDrafted, validatedNow).ready);
  check(
    "unvalidated roles are named",
    teamGateStatus(allDrafted, validatedNow).unvalidatedRoles.length === TEAM_ROLES.length
  );
  check(
    "one changes-requested task blocks the build",
    !teamGateStatus(
      allValidated.map((t) => (t.role === "qa" ? { ...t, status: "changes" } : t)),
      validatedNow
    ).ready
  );
  check("a missing decision blocks the build", !teamGateStatus(allValidated, null).ready);
  check(
    "an unaccepted decision blocks the build",
    !teamGateStatus(allValidated, { decision: "NOW", validatedAt: null }).ready
  );
  check(
    "a validated NEXT decision blocks the build",
    !teamGateStatus(allValidated, { decision: "NEXT", validatedAt: new Date() }).ready
  );
  const ready = teamGateStatus(allValidated, validatedNow);
  check("eight validated tasks + a validated NOW decision is ready", ready.ready, ready.reason);

  // -------------------------------------------------------- delivery notes
  console.log("\ndeliveryNotesFromTasks");
  const notes = deliveryNotesFromTasks(
    TEAM_ROLES.map((role, i) => ({
      role,
      title: `${TEAM_ROLE_SPECS[role].titlePrefix} — ${request.title}`,
      output: `output ${i} `.repeat(300),
    }))
  );
  check("notes include a role-labelled heading", notes.includes("## UX designer —"));
  check("notes include a second role", notes.includes("## Backend engineer —"));
  check("notes are capped for the builder prompt", notes.length <= 9000, `${notes.length}`);
  check("empty outputs are skipped", deliveryNotesFromTasks([{ role: "ux", title: "t", output: "  " }]) === "");

  // Unused-typed helper guard: team drafts stay structurally simple.
  const typedDraft: TeamTaskDraft = drafts[0];
  check("drafts expose role/title/brief/step", Boolean(typedDraft.role && typedDraft.title && typedDraft.brief && typedDraft.step));
  check(
    "asset kind maps cover every role",
    TEAM_ROLES.every((role) => ASSET_KINDS_BY_ROLE[role].length > 0)
  );

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: delivery team covers eight roles, assets, fallbacks and the BA build gate.");
}

main();
