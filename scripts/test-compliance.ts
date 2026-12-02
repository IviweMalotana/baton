/**
 * Unit test for the methodology compliance checklist.
 *
 * Run: npx tsx scripts/test-compliance.ts
 */

import {
  DEFAULT_METHODOLOGY,
  resolveMethodology,
  type ResolvedMethodology,
} from "../src/lib/methodology/catalog";
import {
  computeCompliance,
  type ComplianceRequest,
} from "../src/lib/methodology/compliance";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function evidence(overrides: Partial<ComplianceRequest> = {}): ComplianceRequest {
  return {
    discoveryState: "capturing",
    brd: null,
    uxCheck: null,
    impact: null,
    plan: null,
    build: null,
    checks: [],
    pullReq: null,
    approvals: [],
    designPrototypeUrl: null,
    ...overrides,
  };
}

const brd = {
  narrative: "Stakeholders can approve a brief.",
  gherkin: "Feature: approval",
  acceptanceCriteria: "[]",
};

const full = evidence({
  discoveryState: "confirmed",
  brd,
  uxCheck: { summary: "Feature, no reproduction needed." },
  impact: { summary: "One requirement affected." },
  plan: { summary: "Three steps." },
  build: { summary: "Branch opened." },
  checks: [{ kind: "acceptance", passed: true }],
  pullReq: { url: "https://github.com/acme/repo/pull/1" },
  approvals: [{ decision: "ACCEPTED" }],
});

console.log("methodology compliance\n");

const methodology = resolveMethodology(DEFAULT_METHODOLOGY);
const empty = computeCompliance(methodology, evidence());

check(
  "empty request scores zero",
  empty.score === 0 && empty.satisfiedArtifacts === 0 && empty.satisfiedGates === 0
);
check(
  "counts match the resolved pack",
  empty.totalArtifacts === methodology.artifacts.length &&
    empty.totalGates === methodology.gates.length
);
check(
  "empty request reports missing artefacts",
  empty.artifacts.length > 0 && empty.artifacts.every((a) => a.status === "missing")
);

const complete = computeCompliance(methodology, full);
check(
  "fully evidenced request satisfies every item",
  complete.satisfiedArtifacts === complete.totalArtifacts &&
    complete.satisfiedGates === complete.totalGates &&
    complete.score === 100
);
check(
  "artefact statuses carry key, label and stage",
  complete.artifacts.every((a) => a.key && a.label && a.stage)
);

const noApproval = computeCompliance(
  methodology,
  evidence({ ...full, approvals: [] })
);
check(
  "requirements gates need an ACCEPTED approval",
  noApproval.gates.find((g) => g.key === "requirements-approved")?.status === "missing" &&
    noApproval.gates.find((g) => g.key === "approval")?.status === "missing"
);
check(
  "requirements artefacts still pass with a BRD",
  noApproval.artifacts.find((a) => a.key === "requirements-traceability")?.status ===
    "satisfied"
);
check(
  "a rejected approval does not satisfy the gate",
  computeCompliance(methodology, evidence({ ...full, approvals: [{ decision: "REJECTED" }] }))
    .gates.find((g) => g.key === "requirements-approved")?.status === "missing"
);

const failedChecks = computeCompliance(
  methodology,
  evidence({
    ...full,
    checks: [{ kind: "regression", passed: false }],
  })
);
check(
  "QA gates require a passing check",
  failedChecks.gates.find((g) => g.key === "acceptance-passed")?.status === "missing" &&
    failedChecks.gates.find((g) => g.key === "traceability-complete")?.status ===
      "missing"
);
check(
  "a failing check is not treated as QA evidence",
  failedChecks.artifacts.find((a) => a.key === "acceptance-tests")?.status === "missing"
);

const noPr = computeCompliance(methodology, evidence({ ...full, pullReq: null }));
check(
  "release artefacts need a pull request",
  noPr.artifacts.find((a) => a.key === "increment")?.status === "missing" &&
    noPr.gates.find((g) => g.key === "sprint-review")?.status === "missing"
);

const prototypeOnly = computeCompliance(
  methodology,
  evidence({ ...full, uxCheck: null, designPrototypeUrl: "https://figma.com/file/x" })
);
check(
  "a design prototype satisfies UX evidence",
  prototypeOnly.artifacts.find((a) => a.key === "usability-findings")?.status ===
    "satisfied" &&
    prototypeOnly.gates.find((g) => g.key === "solution-validated")?.status ===
      "satisfied"
);

const custom: ResolvedMethodology = {
  ...methodology,
  artifacts: [
    { key: "brand-new-artefact", label: "Brand-new artefact", stage: "build" },
  ],
  gates: [
    { key: "brand-new-gate", label: "Brand-new gate", stage: "qa", approver: "QA" },
  ],
};
const customCovered = computeCompliance(custom, full);
check(
  "unknown artefact keys fall back to their stage evidence",
  customCovered.artifacts[0]?.status === "satisfied"
);
check(
  "unknown gate keys fall back to their stage evidence",
  customCovered.gates[0]?.status === "satisfied"
);
check(
  "stage fallbacks report missing evidence too",
  computeCompliance(custom, evidence()).artifacts[0]?.status === "missing"
);

const partial = computeCompliance(methodology, evidence({ brd, approvals: [{ decision: "ACCEPTED" }] }));
const satisfied = partial.satisfiedArtifacts + partial.satisfiedGates;
const total = partial.totalArtifacts + partial.totalGates;
check(
  "score is the rounded share of satisfied items",
  partial.score === Math.round((satisfied / total) * 100)
);
check(
  "partial evidence is not reported as compliant",
  partial.score > 0 && partial.score < 100
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: compliance maps methodology artefacts and gates to request evidence.");
