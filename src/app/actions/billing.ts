"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { env, features } from "@/lib/env";
import { getPlan, planCodeFor, isPlanKey } from "@/lib/billing/plans";
import { initializeTransaction } from "@/lib/billing/paystack";

/**
 * Start a Paystack checkout for a paid, self-serve plan.
 *
 * The browser is redirected to Paystack's hosted checkout. Nothing is marked
 * paid until `/billing/callback` or the webhook verifies the transaction.
 */
export async function startCheckout(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    redirect("/settings/billing?error=Only owners and admins can change billing.");
  }

  const rawPlan = String(formData.get("plan") ?? "");
  if (!isPlanKey(rawPlan)) redirect("/settings/billing?error=Unknown plan.");
  const plan = getPlan(rawPlan);
  if (!plan || !plan.paid) redirect("/settings/billing?error=That plan does not need checkout.");
  if (plan.contactOnly) redirect("/settings/billing?error=Enterprise is a contact sale.");

  if (!features.paystack) {
    redirect("/settings/billing?error=Paystack is not configured on this deployment.");
  }
  const planCode = planCodeFor(plan.key);
  if (!planCode) {
    redirect(
      `/settings/billing?error=No Paystack plan code is configured for ${plan.name}.`
    );
  }

  let authorizationUrl: string;
  try {
    const result = await initializeTransaction({
      email: user.email,
      amountMinor: plan.amountMinor,
      currency: env.PAYSTACK_CURRENCY,
      planCode,
      callbackUrl: `${env.APP_URL.replace(/\/$/, "")}/billing/callback`,
      metadata: {
        companyId: user.companyId,
        plan: plan.key,
        userId: user.id,
      },
    });
    authorizationUrl = result.authorization_url;
  } catch (err) {
    const raw = String(err instanceof Error ? err.message : err);
    const friendly = /valid email/i.test(raw)
      ? "Paystack rejected your account email. Use a real email address on your profile, then try again."
      : raw.slice(0, 200);
    redirect(`/settings/billing?error=${encodeURIComponent(friendly)}`);
  }

  redirect(authorizationUrl);
}
