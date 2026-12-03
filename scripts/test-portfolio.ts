/**
 * Unit test for portfolio-level product triage — the PURE logic only.
 * No database, no network.
 *
 * Verifies:
 *   1. The brief carries every request id, its current decision and scores, and
 *      a truncated summary.
 *   2. Model output is normalised: unknown/duplicate ids dropped, ranks
 *      renumbered, scores clamped, invalid decisions rejected, skipped requests
 *      reported.
 *   3. The deterministic fallback orders accepted decisions first and leaves
 *      untriaged work last, without pretending to approve anything.
 *
 * Run: npx tsx scripts/test-portfolio.ts
 */

import {
  buildPortfolioBrief,
  decisionOrder,
  fallbackPortfolio,
  normalizePortfolioDecisions,
  type PortfolioCandidate,
} from "../src/lib/agents/portfolio";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const longSummary = "x".repeat(900);

const candidates: PortfolioCandidate[] = [
  {
    requestId: "req-now",
    title: "Fix VAT rounding on invoices",
    type: "BUG",
    priority: "high",
    status: "AWAITING_APPROVAL",
    summary: "Printed VAT does not match the total.",
    decision: "NOW",
    value: 5,
    risk: 2,
    confidence: 4,
  },
  {
    requestId: "req-new",
    title: "Saved payment methods at checkout",
    type: "FEATURE",
    priority: "medium",
    status: "DISCOVERY",
    summary: longSummary,
    decision: null,
    value: null,
    risk: null,
    confidence: null,
  },
  {
    requestId: "req-later",
    title: "Delivery estimate on product page",
    type: "FEATURE",
    priority: "low",
    status: "PLANNING",
    summary: "",
    decision: "LATER",
    value: 2,
    risk: 3,
    confidence: 2,
  },
];

console.log("\nportfolio — pure logic\n");

console.log("decisionOrder");
check("NOW sorts first", decisionOrder("NOW") === 0);
check("NEXT sorts before LATER", decisionOrder("NEXT") < decisionOrder("LATER"));
check("REVIEW sorts last", decisionOrder("REVIEW") === 4);
check("unknown and null fall to REVIEW", decisionOrder("SOMEDAY") === 4 && decisionOrder(null) === 4);

console.log("\nbuildPortfolioBrief");
const brief = buildPortfolioBrief(candidates);
check("states how many requests must be ranked", brief.includes("Rank all of them from 1 (build first) to 3"));
for (const candidate of candidates) {
  check(`carries ${candidate.requestId}`, brief.includes(`requestId=${candidate.requestId}`), candidate.requestId);
  check(`carries the title for ${candidate.requestId}`, brief.includes(candidate.title));
}
check("shows the current decision and scores", brief.includes("current: NOW · value 5/5 · risk 2/5 · confidence 4/5"));
check("marks untriaged requests", brief.includes("current: not triaged"));
check("uses the description when there is no discovery brief", brief.includes("Printed VAT does not match the total."));
check("marks a request with no summary", brief.includes("summary: (none)"));
check("truncates long summaries", brief.includes("…") && !brief.includes("x".repeat(600)));
check(
  "keeps the candidate order",
  brief.indexOf("req-now") < brief.indexOf("req-new") && brief.indexOf("req-new") < brief.indexOf("req-later")
);

console.log("\nnormalizePortfolioDecisions");
const normalized = normalizePortfolioDecisions(
  {
    decisions: [
      { requestId: "req-later", decision: "next", rank: 5, rationale: "After VAT.", value: 9, risk: 0, confidence: 3.6, dependencies: [" schema migration ", ""] },
      { requestId: "req-now", decision: "NOW", rank: 1, rationale: "Revenue correctness.", value: 4, risk: 2, confidence: 4 },
      { requestId: "does-not-exist", decision: "NOW", rank: 2, rationale: "ghost" },
      { requestId: "req-now", decision: "NO", rank: 3, rationale: "duplicate" },
    ],
  },
  candidates
);
check("keeps only known ids", normalized.decisions.length === 2);
check("drops duplicates", normalized.decisions.filter((d) => d.requestId === "req-now").length === 1);
check("sorts by the model's rank", normalized.decisions[0]?.requestId === "req-now");
check("renumbers ranks from 1", normalized.decisions.map((d) => d.rank).join(",") === "1,2");
check("uppercases decisions", normalized.decisions[1]?.decision === "NEXT");
check("clamps scores into 1..5", normalized.decisions[1]?.value === 5 && normalized.decisions[1]?.risk === 1);
check("rounds scores", normalized.decisions[1]?.confidence === 4);
check("trims dependencies", normalized.decisions[1]?.dependencies.join("|") === "schema migration");
check("reports skipped requests", normalized.missing.join(",") === "req-new");

const arrayForm = normalizePortfolioDecisions(
  [{ requestId: "req-new", decision: "LATER", rank: 9 }, { requestId: "req-now", decision: "NOW" }],
  candidates
);
check("accepts a bare array", arrayForm.decisions.length === 2);
check("sorts a ranked entry before an unranked one", arrayForm.decisions[0]?.requestId === "req-new");
check("keeps the unranked entry last", arrayForm.decisions[1]?.requestId === "req-now");
check("allows an empty rationale", arrayForm.decisions[1]?.rationale === "");

const rankingForm = normalizePortfolioDecisions(
  { ranking: [{ id: "req-now", decision: "NEXT", rank: 1 }] },
  candidates
);
check("accepts the ranking alias and an id key", rankingForm.decisions[0]?.requestId === "req-now");

let threwUnknown = false;
try {
  normalizePortfolioDecisions({ decisions: [{ requestId: "req-now", decision: "MAYBE" }] }, candidates);
} catch {
  threwUnknown = true;
}
check("rejects an unknown decision", threwUnknown);

let threwShape = false;
try {
  normalizePortfolioDecisions({ nope: true }, candidates);
} catch {
  threwShape = true;
}
check("rejects a response with no decision list", threwShape);

console.log("\nfallbackPortfolio");
const fallback = fallbackPortfolio([...candidates].reverse());
check("returns one row per candidate", fallback.length === 3);
check("orders by existing decision first", fallback[0]?.requestId === "req-now" && fallback[1]?.requestId === "req-later");
check("leaves untriaged work last", fallback[2]?.requestId === "req-new" && fallback[2]?.decision === "REVIEW");
check("numbers ranks from 1", fallback.map((d) => d.rank).join(",") === "1,2,3");
check("keeps the existing decision values", fallback[0]?.decision === "NOW" && fallback[1]?.decision === "LATER");
check("labels untriaged work honestly", /not triaged/i.test(fallback[2]?.rationale ?? ""));
check("does not invent approvals", fallback.every((d) => d.decision !== "NOW" || d.requestId === "req-now"));

const sameDecision: PortfolioCandidate[] = [
  { ...candidates[0], requestId: "low-value", value: 2, risk: 4, title: "A" },
  { ...candidates[0], requestId: "high-value", value: 5, risk: 4, title: "B" },
  { ...candidates[0], requestId: "safe", value: 5, risk: 1, title: "C" },
];
const tieBroke = fallbackPortfolio(sameDecision);
check(
  "breaks ties by value then risk",
  tieBroke.map((d) => d.requestId).join(",") === "safe,high-value,low-value"
);

console.log(
  failures === 0
    ? "\nAll portfolio checks passed.\n"
    : `\n${failures} portfolio check(s) failed.\n`
);
process.exit(failures === 0 ? 0 : 1);
