import { db } from "../db";
import { env, features } from "../env";
import { getPlan } from "../billing/plans";
import type { Currency, ProductMetrics } from "./types";

/**
 * MyLittleBA's own aggregate metrics, collected in-process by the console.
 *
 * This is deliberately counts and money only. The platform admin page already
 * shows the per-customer detail; the console must not duplicate it.
 */

function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export async function gatherMyLittleBAMetrics(now = new Date()): Promise<ProductMetrics> {
  const sinceMonth = monthStart(now);
  const since30 = daysAgo(now, 30);

  const [
    companies,
    members,
    requests30d,
    activeCompanies,
    runs30d,
    statusRows,
    failedJobs,
    monthUsage,
    lifetimeUsage,
  ] = await Promise.all([
    db.company.findMany({ select: { plan: true, billingStatus: true } }),
    db.membership.count(),
    db.request.count({ where: { createdAt: { gte: since30 } } }),
    db.request.groupBy({
      by: ["companyId"],
      where: { createdAt: { gte: since30 } },
    }),
    db.agentRun.count({ where: { startedAt: { gte: since30 } } }),
    db.request.groupBy({ by: ["status"], _count: { _all: true } }),
    db.job.count({ where: { status: "error" } }),
    db.aiUsage.aggregate({
      where: { createdAt: { gte: sinceMonth } },
      _sum: { costMicros: true, promptTokens: true, completionTokens: true },
      _count: { _all: true },
    }),
    db.aiUsage.aggregate({
      _sum: { costMicros: true },
    }),
  ]);

  const paidActive = companies.filter((company) => {
    const plan = getPlan(company.plan);
    return (
      company.billingStatus === "active" &&
      Boolean(plan?.paid) &&
      (plan?.amountMinor ?? 0) > 0
    );
  });

  const mrrMinor = paidActive.reduce(
    (sum, company) => sum + (getPlan(company.plan)?.amountMinor ?? 0),
    0
  );

  const statusCounts = new Map(
    statusRows.map((row) => [row.status, row._count._all])
  );

  const revenueCurrency: Currency =
    env.PAYSTACK_CURRENCY.toUpperCase() === "USD" ? "USD" : "ZAR";

  return {
    product: "MyLittleBA",
    version: 1,
    generatedAt: now.toISOString(),
    revenue: {
      currency: revenueCurrency,
      mrr: mrrMinor / 100,
      arr: (mrrMinor / 100) * 12,
      activeSubscriptions: paidActive.length,
      pastDue: companies.filter((company) => company.billingStatus === "past_due")
        .length,
      trialing: companies.filter((company) => {
        const plan = getPlan(company.plan);
        return !plan?.paid;
      }).length,
      // Company has no cancellation timestamp, so this stays unknown rather
      // than pretending zero churn.
      churned30d: null,
    },
    cost: {
      monthToDateUsd: (monthUsage._sum.costMicros ?? 0) / 1_000_000,
      lifetimeUsd: (lifetimeUsage._sum.costMicros ?? 0) / 1_000_000,
      calls: monthUsage._count._all,
      tokensIn: monthUsage._sum.promptTokens ?? 0,
      tokensOut: monthUsage._sum.completionTokens ?? 0,
    },
    usage: {
      workspaces: companies.length,
      activeWorkspaces: activeCompanies.length,
      members,
      requests30d,
      runs30d,
    },
    pipeline: {
      awaitingApproval: statusCounts.get("AWAITING_APPROVAL") ?? 0,
      readyForDev: statusCounts.get("READY_FOR_DEV") ?? 0,
      failedJobs,
    },
    health: {
      ok: features.ai && features.paystack,
      checks: {
        database: true,
        aiProvider: features.ai,
        billing: features.paystack,
      },
    },
    links: {
      app: env.BA_APP_URL,
      admin: `${env.BA_APP_URL.replace(/\/$/, "")}/admin`,
    },
  };
}
