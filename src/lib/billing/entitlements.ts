import type { MethodologyProfile } from "../methodology/catalog";
import { isPlanKey, type PlanKey } from "./plans";

/**
 * Plan entitlements — what a company may use on each commercial tier.
 *
 * This module is deliberately split in two:
 *  - the pure catalogue/helpers (safe to import anywhere, including tests), and
 *  - `usageForCompany`, which is the only function that touches Prisma. It
 *    imports the client lazily so importing the catalogue never opens a DB
 *    connection.
 *
 * `null` means "no enforced limit" (custom/enterprise or unlimited premium
 * packs); it does not mean zero.
 */

export type PlanLimit = number | null;

export interface Entitlements {
  plan: PlanKey;
  name: string;
  maxSeats: PlanLimit;
  requestsPerMonth: PlanLimit;
  /** Premium methodology packs allowed in one stack. */
  premiumPacks: PlanLimit;
  maxProjects: PlanLimit;
  auditAccess: boolean;
  stakeholderLinks: PlanLimit;
  /** Short, human-readable feature list for the billing page. */
  included: readonly string[];
}

const DEFAULT_PLAN: PlanKey = "explorer";

const ENTITLEMENTS: Record<PlanKey, Entitlements> = {
  explorer: {
    plan: "explorer",
    name: "Explorer",
    maxSeats: 1,
    requestsPerMonth: 3,
    premiumPacks: 0,
    maxProjects: 1,
    auditAccess: false,
    stakeholderLinks: 0,
    included: [
      "BABOK + Scrum + Lean UX + BDD",
      "Core methodology packs",
      "1 project",
      "3 requests a month",
      "Demo workspace",
    ],
  },
  pro: {
    plan: "pro",
    name: "Pro",
    maxSeats: 1,
    requestsPerMonth: 30,
    premiumPacks: 1,
    maxProjects: 3,
    auditAccess: false,
    stakeholderLinks: 3,
    included: [
      "Core packs + 1 premium pack",
      "Stakeholder links",
      "3 projects",
      "30 requests a month",
      "Inbox",
    ],
  },
  team: {
    plan: "team",
    name: "Team",
    maxSeats: 5,
    requestsPerMonth: 100,
    premiumPacks: 3,
    maxProjects: 10,
    auditAccess: false,
    stakeholderLinks: 10,
    included: [
      "Core + 3 premium packs",
      "5 seats",
      "10 projects",
      "100 requests a month",
      "Approval inbox",
    ],
  },
  business: {
    plan: "business",
    name: "Business",
    maxSeats: 15,
    requestsPerMonth: 300,
    premiumPacks: null,
    maxProjects: 30,
    auditAccess: true,
    stakeholderLinks: 30,
    included: [
      "All standard packs, unlimited premium packs",
      "15 seats",
      "30 projects",
      "300 requests a month",
      "Audit log",
    ],
  },
  enterprise: {
    plan: "enterprise",
    name: "Enterprise",
    maxSeats: null,
    requestsPerMonth: null,
    premiumPacks: null,
    maxProjects: null,
    auditAccess: true,
    stakeholderLinks: null,
    included: [
      "Custom seats and requests",
      "Unlimited premium packs",
      "Private deployment",
      "Audit log",
      "Onboarding",
    ],
  },
};

/** Limits for a plan. Unknown or missing values fall back to Explorer. */
export function getEntitlements(plan: string | null | undefined): Entitlements {
  const key: PlanKey =
    typeof plan === "string" && isPlanKey(plan) ? plan : DEFAULT_PLAN;
  return ENTITLEMENTS[key];
}

/** True when `used` fits inside `limit`; `null` is unlimited. */
export function isWithinLimit(used: number, limit: PlanLimit): boolean {
  return limit === null || used <= limit;
}

/** Render a limit for the UI: a number or "unlimited". */
export function formatLimit(limit: PlanLimit): string {
  return limit === null ? "unlimited" : String(limit);
}

/**
 * Count premium packs in a resolved methodology stack. Accepts anything with a
 * `profiles` array so callers can pass a full `ResolvedMethodology`.
 */
export function premiumPackCount(
  resolved:
    | { profiles?: ReadonlyArray<Pick<MethodologyProfile, "tier">> }
    | null
    | undefined
): number {
  const profiles = resolved?.profiles ?? [];
  return profiles.filter((profile) => profile.tier === "premium").length;
}

/** Whether a plan allows a stack with this many premium packs. */
export function canUsePremiumPacks(
  plan: string | null | undefined,
  count: number
): boolean {
  return isWithinLimit(count, getEntitlements(plan).premiumPacks);
}

export interface CompanyUsage {
  /** Active memberships, one per user in the workspace. */
  seats: number;
  /** Requests created since the start of the current calendar month. */
  requestsThisMonth: number;
  projects: number;
  repos: number;
}

/**
 * Start of the current calendar month in the server's timezone. Usage resets on
 * the 1st; billing periods are handled separately by Paystack.
 */
export function calendarMonthStart(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/**
 * Live usage counters for one company. This is the only DB-backed helper here;
 * the client is imported lazily to keep the pure catalogue import graph free of
 * Prisma.
 */
export async function usageForCompany(
  companyId: string,
  now: Date = new Date()
): Promise<CompanyUsage> {
  const { db } = await import("../db");
  const monthStart = calendarMonthStart(now);

  const [seats, requestsThisMonth, projects, repos] = await Promise.all([
    db.membership.count({ where: { companyId } }),
    db.request.count({
      where: { companyId, createdAt: { gte: monthStart } },
    }),
    db.project.count({ where: { companyId } }),
    db.repo.count({ where: { companyId } }),
  ]);

  return { seats, requestsThisMonth, projects, repos };
}
