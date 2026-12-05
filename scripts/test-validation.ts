/**
 * Unit test for the validation scenario builder. Pure logic.
 *
 * Run: npx tsx scripts/test-validation.ts
 */

import { buildValidationScenario, validationVerdict } from "../src/lib/agents/validation";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\nvalidation\n");

const scenario = buildValidationScenario({
  title: "VAT totals agree",
  acceptance: ["VAT is 2.00 on 10.01", "Printed total is 12.01"],
  rules: [{ given: "a one-line invoice", when: "I open it", then: "the VAT line reads 2.00" }],
});

check("names the behaviour", scenario.includes("VAT totals agree"));
check("carries acceptance criteria", scenario.includes("VAT is 2.00 on 10.01") && scenario.includes("Printed total is 12.01"));
check("carries the Given/When/Then rule", scenario.includes("Given a one-line invoice when I open it then the VAT line reads 2.00"));
check("demands observed behaviour", /actually shows the described behaviour/i.test(scenario));

const bare = buildValidationScenario({ title: "Export works", acceptance: [] });
check("works with no criteria", bare.includes("Export works"));
check("does not emit empty acceptance", !bare.includes("Acceptance: ."));

console.log("");
console.log("verdict");
check("failed before + passed after is validated", validationVerdict("failed", "passed").verdict === "validated");
check("passed before + passed after means no change", validationVerdict("passed", "passed").verdict === "no-change");
check("a failed after-run fails the change", validationVerdict("failed", "failed").verdict === "failed");
check("no after-run is not run", validationVerdict("failed", null).verdict === "not-run");
check("a running after-run is pending", validationVerdict(null, "running").verdict === "pending");
check("passed after with no baseline still validates", validationVerdict(null, "passed").verdict === "validated");

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: validation scenarios carry the story, criteria and rules.");
