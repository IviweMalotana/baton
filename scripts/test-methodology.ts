/**
 * Unit test for the methodology process-pack resolver.
 *
 * Run: npx tsx scripts/test-methodology.ts
 */

import {
  MyLittleBA_STAGES,
  DEFAULT_METHODOLOGY,
  METHODOLOGY_PROFILES,
  isValidMethodologySelection,
  normalizeMethodologySelection,
  parseMethodologySelection,
  resolveMethodology,
} from "../src/lib/methodology/catalog";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("methodology engine\n");

const fallback = parseMethodologySelection("");
check(
  "defaults to BABOK + Scrum + Lean UX + BDD + lightweight governance",
  fallback.analysis === "babok" &&
    fallback.delivery === "scrum" &&
    fallback.product === "leanux" &&
    fallback.quality === "bdd" &&
    fallback.governance === "none"
);

const invalid = normalizeMethodologySelection({
  analysis: "not-a-framework",
  delivery: "scrum",
  product: "leanux",
  quality: "bdd",
  governance: "none",
});
check("unknown frameworks fall back safely", invalid.analysis === "babok");

check(
  "valid selection is accepted",
  isValidMethodologySelection({
    analysis: "ireb",
    delivery: "safe",
    product: "double-diamond",
    quality: "istqb",
    governance: "pmbok",
  })
);
check(
  "invalid selection is rejected",
  !isValidMethodologySelection({
    analysis: "ireb",
    delivery: "not-real",
    product: "leanux",
    quality: "bdd",
    governance: "none",
  })
);

const startup = resolveMethodology(DEFAULT_METHODOLOGY);
check("default stack is core", startup.tier === "core");
check("default stack includes stakeholder map", startup.artifacts.some((a) => a.key === "stakeholder-map"));
check("default stack includes definition of done", startup.artifacts.some((a) => a.key === "definition-of-done"));
check("default stack includes BDD example map", startup.artifacts.some((a) => a.key === "example-map"));
check(
  "prompt block names the stack and artefacts",
  startup.promptBlock.includes("IIBA BABOK v3") &&
    startup.promptBlock.includes("Required artefacts") &&
    startup.promptBlock.includes("Quality checks")
);
check(
  "every stage has a notes array",
  MyLittleBA_STAGES.every((stage) => Array.isArray(startup.stageNotes[stage]))
);

const regulated = resolveMethodology({
  analysis: "ireb",
  delivery: "hybrid",
  product: "double-diamond",
  quality: "istqb",
  governance: "pmbok",
});
check("premium stack is detected", regulated.tier === "premium");
check(
  "regulated stack includes IREB traceability",
  regulated.artifacts.some((a) => a.key === "traceability-matrix")
);
check(
  "regulated stack includes PMBOK charter",
  regulated.artifacts.some((a) => a.key === "project-charter")
);
check(
  "regulated stack includes ISTQB test plan",
  regulated.artifacts.some((a) => a.key === "test-plan")
);
check(
  "regulated stack includes stage gates",
  regulated.gates.some((g) => g.key === "scope-baseline") &&
    regulated.gates.some((g) => g.key === "exit-criteria-met")
);
check(
  "artefacts are deduplicated",
  new Set(regulated.artifacts.map((a) => a.key)).size === regulated.artifacts.length
);
check(
  "all profile keys are registered",
  Object.values(METHODOLOGY_PROFILES).every((profile) => profile.key in METHODOLOGY_PROFILES)
);
check(
  "extended packs are available",
  ["agileba", "less", "design-thinking", "six-sigma", "itil"].every(
    (key) => key in METHODOLOGY_PROFILES
  )
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: methodology stacks resolve to artefacts, gates and prompt rules.");
