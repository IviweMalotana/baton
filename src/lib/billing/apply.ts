import { db } from "../db";
import { isPlanKey, type PlanKey } from "./plans";

/**
 * Apply a verified Paystack payment/subscription to a company.
 *
 * Callers must verify the transaction or webhook signature first; this helper
 * only persists the resulting state.
 */
export async function activateCompanyPlan(args: {
  companyId: string;
  plan: string;
  customerCode?: string | null;
  subscriptionCode?: string | null;
  planCode?: string | null;
  periodEnd?: Date | null;
}): Promise<PlanKey | null> {
  if (!isPlanKey(args.plan)) return null;

  await db.company.update({
    where: { id: args.companyId },
    data: {
      plan: args.plan,
      billingStatus: "active",
      billingCustomerCode: args.customerCode ?? undefined,
      billingSubscriptionCode: args.subscriptionCode ?? undefined,
      billingPlanCode: args.planCode ?? undefined,
      billingCurrentPeriodEnd:
        args.periodEnd ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  return args.plan;
}
