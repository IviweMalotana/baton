/**
 * Unit test for the validation scenario builder. Pure logic.
 *
 * Run: npx tsx scripts/test-validation.ts
 */

import { buildValidationScenario, validationEvidenceMarkdown, validationVerdict } from "../src/lib/agents/validation";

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
console.log("evidence pack");
const pack = validationEvidenceMarkdown({
  requestTitle: "VAT totals",
  story: { key: "S1", title: "VAT line", acceptance: ["VAT reads 2.00"] },
  before: { status: "failed", url: "https://before", detail: "VAT mismatch", steps: ["open invoice"] },
  after: { status: "passed", url: "https://after", detail: "all steps passed", steps: ["open invoice", "read VAT"] },
  verdict: "validated",
  note: "Finance confirmed",
  approvedBy: "ba@acme.test",
  approvedAt: new Date(0),
});
check("names the request and story", pack.includes("VAT totals") && pack.includes("S1 · VAT line"));
check("records the verdict and acceptance", pack.includes("validated") && pack.includes("VAT reads 2.00"));
check("records both runs and steps", pack.includes("https://before") && pack.includes("https://after") && pack.includes("read VAT"));
check("records the approval", pack.includes("ba@acme.test") && pack.includes("1970-01-01"));
check("records the note", pack.includes("Finance confirmed"));

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: validation scenarios carry the story, criteria and rules.");
