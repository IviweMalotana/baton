/**
 * Offline unit test for plan entitlements.
 *
 * Pure logic only: this script imports the catalogue and methodology resolver,
 * never touches Prisma. Run: npx tsx scripts/test-entitlements.ts
 */

import {
  calendarMonthStart,
  canUsePremiumPacks,
  formatLimit,
  getEntitlements,
  isWithinLimit,
  premiumPackCount,
} from "../src/lib/billing/entitlements";
import { resolveMethodology } from "../src/lib/methodology/catalog";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("plan entitlements\n");

// --- Defaults ---------------------------------------------------------------
for (const unknown of [null, undefined, "", "gold", "PRO"]) {
  const entitlements = getEntitlements(unknown);
  check(
    `unknown plan (${JSON.stringify(unknown)}) falls back to Explorer`,
    entitlements.plan === "explorer" &&
      entitlements.maxSeats === 1 &&
      entitlements.requestsPerMonth === 3 &&
      entitlements.premiumPacks === 0 &&
      entitlements.maxProjects === 1 &&
      entitlements.auditAccess === false
  );
}

// --- Per-plan limits --------------------------------------------------------
const expected = [
  {
    plan: "explorer",
    name: "Explorer",
    seats: 1,
    requests: 3,
    premium: 0,
    projects: 1,
    audit: false,
    links: 0,
  },
  {
    plan: "pro",
    name: "Pro",
    seats: 1,
    requests: 30,
    premium: 1,
    projects: 3,
    audit: false,
    links: 3,
  },
  {
    plan: "team",
    name: "Team",
    seats: 5,
    requests: 100,
    premium: 3,
    projects: 10,
    audit: false,
    links: 10,
  },
  {
    plan: "business",
    name: "Business",
    seats: 15,
    requests: 300,
    premium: null,
    projects: 30,
    audit: true,
    links: 30,
  },
  {
    plan: "enterprise",
    name: "Enterprise",
    seats: null,
    requests: null,
    premium: null,
    projects: null,
    audit: true,
    links: null,
  },
] as const;

for (const row of expected) {
  const entitlements = getEntitlements(row.plan);
  check(
    `${row.name} has the expected limits`,
    entitlements.plan === row.plan &&
      entitlements.name === row.name &&
      entitlements.maxSeats === row.seats &&
      entitlements.requestsPerMonth === row.requests &&
      entitlements.premiumPacks === row.premium &&
      entitlements.maxProjects === row.projects &&
      entitlements.auditAccess === row.audit &&
      entitlements.stakeholderLinks === row.links,
    JSON.stringify(entitlements)
  );
  check(
    `${row.name} advertises included features`,
    entitlements.included.length > 0
  );
}

check("only Business and Enterprise include audit access",
  getEntitlements("explorer").auditAccess === false &&
    getEntitlements("pro").auditAccess === false &&
    getEntitlements("team").auditAccess === false &&
    getEntitlements("business").auditAccess === true &&
    getEntitlements("enterprise").auditAccess === true);

// --- Premium pack counts ----------------------------------------------------
const coreStack = resolveMethodology({
  analysis: "babok",
  delivery: "scrum",
  product: "leanux",
  quality: "bdd",
  governance: "none",
});
check("core stack has no premium packs", premiumPackCount(coreStack) === 0);

const onePremium = resolveMethodology({
  analysis: "ireb",
  delivery: "scrum",
  product: "leanux",
  quality: "bdd",
  governance: "none",
});
check("one premium profile is counted", premiumPackCount(onePremium) === 1);

const heavyStack = resolveMethodology({
  analysis: "ireb",
  delivery: "safe",
  product: "design-thinking",
  quality: "istqb",
  governance: "pmbok",
});
check("five premium profiles are counted", premiumPackCount(heavyStack) === 5);

check("premiumPackCount tolerates missing input",
  premiumPackCount(null) === 0 && premiumPackCount({}) === 0);

// --- Allowances -------------------------------------------------------------
check("Explorer allows a core stack", canUsePremiumPacks("explorer", 0));
check("Explorer rejects one premium pack", !canUsePremiumPacks("explorer", 1));
check("Pro allows one premium pack", canUsePremiumPacks("pro", 1));
check("Pro rejects two premium packs", !canUsePremiumPacks("pro", 2));
check("Team allows three premium packs", canUsePremiumPacks("team", 3));
check("Team rejects four premium packs", !canUsePremiumPacks("team", 4));
check("Business has no premium limit", canUsePremiumPacks("business", 99));
check("Enterprise has no premium limit", canUsePremiumPacks("enterprise", 99));
check("unknown plan uses Explorer's allowance",
  canUsePremiumPacks("gold", 0) && !canUsePremiumPacks("gold", 1));

// --- Limit helpers ----------------------------------------------------------
check("formatLimit renders a number", formatLimit(3) === "3");
check("formatLimit renders unlimited", formatLimit(null) === "unlimited");
check("isWithinLimit accepts the boundary", isWithinLimit(3, 3));
check("isWithinLimit rejects one over", !isWithinLimit(4, 3));
check("isWithinLimit treats null as unlimited", isWithinLimit(1_000, null));

// --- Calendar month ---------------------------------------------------------
const midMonth = new Date(2026, 11, 2, 15, 30, 45);
const monthStart = calendarMonthStart(midMonth);
check(
  "calendarMonthStart snaps to the 1st at midnight",
  monthStart.getFullYear() === 2026 &&
    monthStart.getMonth() === 11 &&
    monthStart.getDate() === 1 &&
    monthStart.getHours() === 0 &&
    monthStart.getMinutes() === 0 &&
    monthStart.getSeconds() === 0
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: plan entitlements, premium allowances and usage limits behave correctly.");
