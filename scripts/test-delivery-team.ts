/**
 * Unit test for the delivery-team engine's PURE logic — roles, task specs and
 * dependencies, deterministic briefs, company-asset filtering, fallbacks,
 * normalization, dependency blocking and the build gate.
 * No database, no network.
 *
 * Verifies:
 *   1. Eight roles own thirteen tasks, every key is unique, and every
 *      dependency names a real, earlier task.
 *   2. Briefs carry the BRD, plan, prototype, DevOps notes and the dependency
 *      list, and each task names the work that task owns.
 *   3. Assets are filtered per role and only active/known kinds are injected.
 *   4. A missing/failed agent produces a labelled fallback, per task; a
 *      validated task is never overwritten by a re-run.
 *   5. Dependencies block validation until their own task is validated.
 *   6. The build gate refuses a partial, unvalidated or non-NOW team.
 *   7. Delivery notes for the builder are role-labelled and capped.
 *
 * Run: npx tsx scripts/test-delivery-team.ts
 */

import {
  ASSET_KINDS_BY_ROLE,
  PRODUCT_ASSET_KINDS,
  PRODUCT_DECISIONS,
  TEAM_ROLES,
  TEAM_ROLE_SPECS,
  TEAM_TASK_SPECS,
  assetContextForKinds,
  blockingDependencies,
  buildAssetContext,
  buildFallbackOutput,
  buildTaskBriefs,
  deliveryNotesFromTasks,
  filterAssetsForRole,
  normalizeTeamTasks,
  parseDependsOn,
  roleLabel,
  taskSpec,
  teamGateStatus,
  type AssetLike,
  type DeliveryRole,
  type ExistingTeamTask,
  type RoleOutput,
  type TeamGateTask,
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
  { kind: "brand", title: "Brand book", content: "Primary colour is MyLittleBA blue.", status: "active" },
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
    "every role has a label and step",
    TEAM_ROLES.every((role) => {
      const spec = TEAM_ROLE_SPECS[role];
      return Boolean(spec.label) && Boolean(spec.step);
    })
  );
  check("roleLabel maps a known role", roleLabel("ux") === "UX designer");
  check("roleLabel passes through an unknown role", roleLabel("legal") === "legal");
  check(
    "the four product decisions are NOW/NEXT/LATER/NO",
    JSON.stringify([...PRODUCT_DECISIONS]) === JSON.stringify(["NOW", "NEXT", "LATER", "NO"])
  );

  // ------------------------------------------------------------ task specs
  console.log("\nTEAM_TASK_SPECS");
  const keyIndex = new Map(TEAM_TASK_SPECS.map((spec, index) => [spec.key, index]));
  check("thirteen specialist tasks", TEAM_TASK_SPECS.length === 13, `${TEAM_TASK_SPECS.length}`);
  check("task keys are unique", keyIndex.size === TEAM_TASK_SPECS.length);
  check(
    "every task has a role, title, step and three focus points",
    TEAM_TASK_SPECS.every(
      (spec) =>
        TEAM_ROLES.includes(spec.role) &&
        Boolean(spec.title) &&
        Boolean(spec.step) &&
        spec.focus.length >= 3
    )
  );
  check(
    "every role owns at least one task",
    TEAM_ROLES.every((role) => TEAM_TASK_SPECS.some((spec) => spec.role === role))
  );
  check(
    "design and engineering roles own more than one task",
    (["ux", "copy", "frontend", "backend", "qa"] as DeliveryRole[]).every(
      (role) => TEAM_TASK_SPECS.filter((spec) => spec.role === role).length >= 2
    )
  );
  check(
    "every dependency names another declared task",
    TEAM_TASK_SPECS.every((spec) =>
      spec.dependsOn.every((key) => key !== spec.key && keyIndex.has(key))
    ),
    TEAM_TASK_SPECS.flatMap((spec) => spec.dependsOn.filter((key) => !keyIndex.has(key))).join(", ")
  );
  check(
    "dependencies always point to an earlier task",
    TEAM_TASK_SPECS.every((spec, index) =>
      spec.dependsOn.every((key) => (keyIndex.get(key) ?? Infinity) < index)
    )
  );
  check(
    "the sprint has real chains, not a flat role list",
    TEAM_TASK_SPECS.some((spec) => spec.dependsOn.length >= 2) &&
      TEAM_TASK_SPECS.filter((spec) => spec.dependsOn.length > 0).length >= 8
  );
  check("taskSpec finds a task by key", taskSpec("ux-flow")?.title === "UX flow and states");
  check("taskSpec returns undefined for an unknown key", taskSpec("nope") === undefined);

  // ---------------------------------------------------------------- briefs
  console.log("\nbuildTaskBriefs");
  const drafts = buildTaskBriefs(request, brd, plan);
  check("one brief per task", drafts.length === TEAM_TASK_SPECS.length, `${drafts.length}`);
  check(
    "briefs keep the canonical order and sortOrder",
    drafts.every((draft, index) => draft.key === TEAM_TASK_SPECS[index].key && draft.sortOrder === index)
  );
  check(
    "every draft keeps its role and focus list",
    drafts.every(
      (draft, index) =>
        draft.role === TEAM_TASK_SPECS[index].role &&
        JSON.stringify(draft.focus) === JSON.stringify(TEAM_TASK_SPECS[index].focus)
    )
  );
  check(
    "every title names the task and the request",
    drafts.every(
      (draft, index) =>
        draft.title.includes(TEAM_TASK_SPECS[index].title) && draft.title.includes(request.title)
    )
  );
  check(
    "every brief carries the request, BRD and plan",
    drafts.every(
      (draft) =>
        draft.brief.includes(request.description) &&
        draft.brief.includes(brd.narrative) &&
        draft.brief.includes(plan.summary)
    )
  );
  check(
    "every brief carries every acceptance criterion",
    drafts.every((draft) => brd.acceptanceCriteria.every((c) => draft.brief.includes(c)))
  );
  check(
    "every brief carries the plan steps and likely files",
    drafts.every(
      (draft) =>
        plan.steps.every((step) => draft.brief.includes(step)) &&
        plan.files.every((file) => draft.brief.includes(file))
    )
  );
  check(
    "the prototype URL and DevOps notes reach every brief",
    drafts.every(
      (draft) =>
        draft.brief.includes("https://figma.com/file/export-flow") &&
        draft.brief.includes("ORDERS_EXPORT_BUCKET")
    )
  );

  const draftOf = (key: string) => drafts.find((draft) => draft.key === key)!;
  check(
    "a dependent brief names its dependency",
    draftOf("ux-components").brief.includes("## Depends on") &&
      draftOf("ux-components").brief.includes("UX flow and states (ux-flow)")
  );
  check(
    "a first task has no dependency section",
    !draftOf("ux-flow").brief.includes("## Depends on")
  );
  check("UX flow covers flow, states and accessibility", /user flow/i.test(draftOf("ux-flow").brief) && /error/i.test(draftOf("ux-flow").brief) && /accessibility/i.test(draftOf("ux-flow").brief));
  check("UX components covers reuse and anatomy", /reuse/i.test(draftOf("ux-components").brief) && /anatomy/i.test(draftOf("ux-components").brief));
  check("UI copy covers labels and empty states", /label/i.test(draftOf("copy-ui").brief) && /empty/i.test(draftOf("copy-ui").brief));
  check("release/help copy covers release and help language", /release note/i.test(draftOf("copy-release-help").brief) && /help-article/i.test(draftOf("copy-release-help").brief));
  check("frontend UI covers components and state", /components/i.test(draftOf("frontend-ui").brief) && /state/i.test(draftOf("frontend-ui").brief));
  check("frontend integration covers API and retries", /API/i.test(draftOf("frontend-integration").brief) && /retry/i.test(draftOf("frontend-integration").brief));
  check("backend data covers model and migration", /data model/i.test(draftOf("backend-data").brief) && /migration/i.test(draftOf("backend-data").brief));
  check("backend API covers permissions and scoping", /permissions/i.test(draftOf("backend-api").brief) && /scoping/i.test(draftOf("backend-api").brief));
  check("DevOps covers deploy and rollback", /deploy path/i.test(draftOf("devops-release").brief) && /rollback/i.test(draftOf("devops-release").brief));
  check("QA plan covers criteria and traceability", /acceptance criterion/i.test(draftOf("qa-plan").brief) && /traceability/i.test(draftOf("qa-plan").brief));
  check("QA edge cases cover concurrency and automation", /concurrency/i.test(draftOf("qa-edge").brief) && /automation/i.test(draftOf("qa-edge").brief));
  check("release notes cover customer and technical notes", /customer-facing/i.test(draftOf("release-notes").brief) && /technical note/i.test(draftOf("release-notes").brief));
  check("help article covers steps and FAQs", /step-by-step/i.test(draftOf("docs-help").brief) && /FAQ/i.test(draftOf("docs-help").brief));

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
  const componentDraft = draftOf("ux-components");
  const fallback = buildFallbackOutput(componentDraft, "no AI provider is configured");
  check("fallback is labelled as a fallback", fallback.startsWith("Fallback draft"));
  check("fallback names the role, task and reason", fallback.includes("UX designer") && fallback.includes(componentDraft.title) && fallback.includes("no AI provider is configured"));
  check("fallback lists this task's work, not another task's", fallback.includes("Anatomy and variants") && !fallback.includes("Loading, empty, error and permission states"));
  check("fallback says it is not validated", /not validated/i.test(fallback));

  // Outputs are keyed per task, so two tasks in one role stay independent.
  const partialOutputs: Record<string, RoleOutput> = {};
  for (const spec of TEAM_TASK_SPECS.slice(0, -1)) {
    partialOutputs[spec.key] = { output: `${spec.key} handoff`, model: "test-model" };
  }
  const normalized = normalizeTeamTasks(drafts, partialOutputs);
  check("normalization returns one task per spec", normalized.length === TEAM_TASK_SPECS.length);
  check(
    "provided outputs are kept with their model",
    normalized.filter((t) => t.key !== "docs-help").every((t) => t.output === `${t.key} handoff` && t.model === "test-model")
  );
  const docsTask = normalized.find((t) => t.key === "docs-help")!;
  check("a missing output becomes a labelled fallback", docsTask.model === "fallback" && docsTask.output.startsWith("Fallback draft"));
  check("fallbacks stay drafted, never validated", normalized.every((t) => t.status === "drafted"));
  check("normalization sorts by sortOrder", normalized.every((t, i) => t.sortOrder === i));
  check(
    "outputs for one task never fill its sibling in the same role",
    normalizeTeamTasks(drafts, { "ux-flow": { output: "flow only", model: "m" } }).find((t) => t.key === "ux-components")?.model === "fallback"
  );

  const existing: ExistingTeamTask[] = [
    { key: "ux-flow", role: "ux", status: "validated", output: "BA-approved UX flow", model: "approved-model" },
    { key: "copy-ui", role: "copy", status: "changes", output: "old copy draft", model: "old-model" },
  ];
  const rerun = normalizeTeamTasks(
    drafts,
    { "copy-ui": { output: "new copy draft", model: "new-model" } },
    existing
  );
  const keptUx = rerun.find((t) => t.key === "ux-flow")!;
  const redraftedCopy = rerun.find((t) => t.key === "copy-ui")!;
  check("a validated task is never overwritten", keptUx.output === "BA-approved UX flow" && keptUx.status === "validated");
  check("its sibling task can still be drafted", rerun.find((t) => t.key === "ux-components")?.status === "drafted");
  check("a changes-requested task can be re-drafted", redraftedCopy.output === "new copy draft" && redraftedCopy.status === "drafted");

  const legacyExisting: ExistingTeamTask[] = [
    { role: "ux", status: "validated", output: "legacy approved UX", model: "legacy-model" },
  ];
  const legacyRerun = normalizeTeamTasks(drafts, {}, legacyExisting);
  check(
    "a legacy keyless approval lands on the role's first task only",
    legacyRerun.find((t) => t.key === "ux-flow")?.status === "validated" &&
      legacyRerun.find((t) => t.key === "ux-components")?.status === "drafted"
  );

  // ----------------------------------------------------------- dependencies
  console.log("\ndependencies");
  check("parseDependsOn reads a JSON array", JSON.stringify(parseDependsOn('["a","b"]')) === JSON.stringify(["a", "b"]));
  check("parseDependsOn drops blanks", JSON.stringify(parseDependsOn('["a"," ",""]')) === JSON.stringify(["a"]));
  check("parseDependsOn tolerates empty and invalid values", parseDependsOn("").length === 0 && parseDependsOn("not json").length === 0 && parseDependsOn(null).length === 0);
  check("parseDependsOn ignores non-arrays", parseDependsOn('{"a":1}').length === 0);

  const siblingTasks = [
    { key: "ux-flow", title: "UX flow and states", status: "validated" },
    { key: "ux-components", title: "Components and design-system assets", status: "drafted" },
    { key: "copy-ui", title: "Interface copy", status: "changes" },
  ];
  check(
    "validated dependencies do not block",
    blockingDependencies({ key: "ux-components", dependsOn: '["ux-flow"]' }, siblingTasks).length === 0
  );
  const blocked = blockingDependencies(
    { key: "frontend-ui", dependsOn: '["ux-components","copy-ui"]' },
    siblingTasks
  );
  check(
    "unvalidated dependencies block, with labels",
    blocked.length === 2 && blocked.some((b) => b.key === "ux-components") && blocked.some((b) => b.title === "Interface copy")
  );
  check(
    "a missing dependency row still blocks",
    blockingDependencies({ key: "qa-plan", dependsOn: '["ghost-task"]' }, siblingTasks)[0]?.key === "ghost-task"
  );
  check(
    "a task with no dependencies is never blocked",
    blockingDependencies({ key: "ux-flow", dependsOn: "[]" }, siblingTasks).length === 0
  );

  // ---------------------------------------------------------------- gate
  console.log("\nteamGateStatus");
  const allDrafted: TeamGateTask[] = TEAM_TASK_SPECS.map((spec) => ({ key: spec.key, role: spec.role, status: "drafted" }));
  const allValidated: TeamGateTask[] = TEAM_TASK_SPECS.map((spec) => ({ key: spec.key, role: spec.role, status: "validated" }));
  const validatedNow = { decision: "NOW", validatedAt: new Date() };

  check("empty team is not ready", !teamGateStatus([], validatedNow).ready);
  check(
    "every missing task is named",
    teamGateStatus([], validatedNow).missingKeys.length === TEAM_TASK_SPECS.length
  );
  check("drafted tasks block the build", !teamGateStatus(allDrafted, validatedNow).ready);
  check(
    "unvalidated tasks are named",
    teamGateStatus(allDrafted, validatedNow).unvalidatedKeys.length === TEAM_TASK_SPECS.length
  );
  check(
    "one changes-requested task blocks the build",
    !teamGateStatus(
      allValidated.map((t) => (t.key === "qa-edge" ? { ...t, status: "changes" } : t)),
      validatedNow
    ).ready
  );
  check(
    "a dropped task blocks the build",
    teamGateStatus(allValidated.filter((t) => t.key !== "docs-help"), validatedNow).missingKeys.join(",") === "docs-help"
  );
  check(
    "legacy keyless approvals only cover each role's first task",
    !teamGateStatus(
      ["ux", "copy", "frontend", "backend", "devops", "qa", "release", "docs"].map((role) => ({
        role,
        status: "validated",
      })),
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
  check("thirteen validated tasks + a validated NOW decision is ready", ready.ready, ready.reason);

  // -------------------------------------------------------- delivery notes
  console.log("\ndeliveryNotesFromTasks");
  const notes = deliveryNotesFromTasks(
    TEAM_TASK_SPECS.map((spec, i) => ({
      role: spec.role,
      title: `${spec.title} — ${request.title}`,
      output: `output ${i} `.repeat(300),
    }))
  );
  check("notes include a role-labelled heading", notes.includes("## UX designer —"));
  check("notes include a second role", notes.includes("## Copywriter —"));
  check("notes are capped for the builder prompt", notes.length <= 9000, `${notes.length}`);
  check("the cap drops later handoffs rather than overflowing", !notes.includes("## Help articles drafter"));
  check("empty outputs are skipped", deliveryNotesFromTasks([{ role: "ux", title: "t", output: "  " }]) === "");

  // Unused-typed helper guard: task drafts stay structurally simple.
  const typedDraft: TeamTaskDraft = drafts[0];
  check(
    "drafts expose key/role/title/brief/step/focus/dependsOn",
    Boolean(
      typedDraft.key &&
        typedDraft.role &&
        typedDraft.title &&
        typedDraft.brief &&
        typedDraft.step &&
        typedDraft.focus.length > 0 &&
        Array.isArray(typedDraft.dependsOn)
    )
  );
  check(
    "asset kind maps cover every role",
    TEAM_ROLES.every((role) => ASSET_KINDS_BY_ROLE[role].length > 0)
  );

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: delivery team covers roles, task dependencies, assets, fallbacks and the BA build gate.");
}

main();
