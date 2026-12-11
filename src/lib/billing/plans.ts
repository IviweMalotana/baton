import { env } from "../env";

/**
 * Commercial plan catalogue.
 *
 * Paystack plan codes are created in the Paystack dashboard. The codes are read
 * from env so no live secret or plan identifier is committed. Amounts are in the
 * minor unit of PAYSTACK_CURRENCY.
 */

export type PlanKey = "explorer" | "pro" | "team" | "business" | "enterprise";

export interface PlanDefinition {
  key: PlanKey;
  name: string;
  priceLabel: string;
  cadence: string;
  amountMinor: number;
  seats: string;
  requests: string;
  includes: string[];
  paid: boolean;
  contactOnly?: boolean;
}

export const PLANS: PlanDefinition[] = [
  {
    key: "explorer",
    name: "Explorer",
    priceLabel: "$0",
    cadence: "no card",
    amountMinor: 0,
    seats: "1 seat",
    requests: "3 requests / month",
    includes: ["BABOK + Scrum + BDD", "Core templates", "Demo workspace"],
    paid: false,
  },
  {
    key: "pro",
    name: "Pro",
    priceLabel: "R1,799",
    cadence: "per BA / month",
    amountMinor: parseAmount(env.PAYSTACK_AMOUNT_PRO, 179900),
    seats: "1 seat",
    requests: "30 requests / month",
    includes: ["Core packs + 1 premium pack", "Stakeholder link", "Inbox"],
    paid: true,
  },
  {
    key: "team",
    name: "Team",
    priceLabel: "$499",
    cadence: "per month",
    amountMinor: parseAmount(env.PAYSTACK_AMOUNT_TEAM, 49900),
    seats: "up to 5 seats",
    requests: "100 requests / month",
    includes: ["Core + 3 premium packs", "Approval inbox", "Value dashboard"],
    paid: true,
  },
  {
    key: "business",
    name: "Business",
    priceLabel: "$1,499",
    cadence: "per month",
    amountMinor: parseAmount(env.PAYSTACK_AMOUNT_BUSINESS, 149900),
    seats: "up to 15 seats",
    requests: "300 requests / month",
    includes: ["All standard packs", "Audit export", "Priority support"],
    paid: true,
  },
  {
    key: "enterprise",
    name: "Enterprise",
    priceLabel: "From $25k",
    cadence: "per year",
    amountMinor: 0,
    seats: "custom",
    requests: "custom",
    includes: ["Custom / private packs", "Private deployment", "Onboarding"],
    paid: true,
    contactOnly: true,
  },
];

function parseAmount(raw: string, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : fallback;
}

/**
 * Plans shown to a single BA. MyLittleBA is sold to one practitioner at a time for
 * now, so the team/business tiers stay defined above (existing workspaces still
 * resolve their entitlements) but are not offered in the pricing or billing UI.
 */
export const PUBLIC_PLANS = PLANS.filter(
  (plan) => plan.key === "explorer" || plan.key === "pro"
);

export function getPlan(key: string): PlanDefinition | null {
  return PLANS.find((plan) => plan.key === key) ?? null;
}

export function isPlanKey(value: string): value is PlanKey {
  return PLANS.some((plan) => plan.key === value);
}

/** Paystack plan code for a paid, self-serve tier. */
export function planCodeFor(key: PlanKey): string | null {
  switch (key) {
    case "pro":
      return env.PAYSTACK_PLAN_PRO || null;
    case "team":
      return env.PAYSTACK_PLAN_TEAM || null;
    case "business":
      return env.PAYSTACK_PLAN_BUSINESS || null;
    default:
      return null;
  }
}

/** Reverse-map a Paystack plan code back to a MyLittleBA plan key. */
export function planKeyForCode(code: string | null | undefined): PlanKey | null {
  if (!code) return null;
  if (code === env.PAYSTACK_PLAN_PRO) return "pro";
  if (code === env.PAYSTACK_PLAN_TEAM) return "team";
  if (code === env.PAYSTACK_PLAN_BUSINESS) return "business";
  return null;
}

export function isPremiumPlan(plan: string | null | undefined): boolean {
  return plan === "team" || plan === "business" || plan === "enterprise";
}
