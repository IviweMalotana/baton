import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { activateCompanyPlan } from "@/lib/billing/apply";
import {
  parsePaystackMetadata,
  verifyTransaction,
} from "@/lib/billing/paystack";
import { getPlan, isPlanKey, planKeyForCode } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Billing · MyLittleBA",
  robots: { index: false, follow: false },
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function BillingCallbackPage(
  props: {
    searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  const reference = firstParam(searchParams?.reference);

  let error: string | null = null;
  let planName: string | null = null;

  if (!reference) {
    error = "Paystack did not return a transaction reference.";
  } else {
    const eventId = `verify:${reference}`;
    const existing = await db.billingEvent.findUnique({
      where: { provider_eventId: { provider: "paystack", eventId } },
      select: { id: true },
    });

    try {
      const transaction = await verifyTransaction(reference);
      if (transaction.status !== "success") {
        error = `Paystack reports this payment as ${transaction.status}.`;
      } else {
        const metadata = parsePaystackMetadata(transaction.metadata);
        if (metadata.companyId !== user.companyId) {
          error = "This payment belongs to a different workspace.";
        } else {
          const plan = metadata.plan ?? planKeyForCode(transaction.plan?.plan_code);
          if (!plan || !isPlanKey(plan)) {
            error = "This payment is not linked to a MyLittleBA plan.";
          } else {
            await activateCompanyPlan({
              companyId: user.companyId,
              plan,
              customerCode: transaction.customer?.customer_code ?? null,
              subscriptionCode: transaction.subscription_code ?? null,
              planCode: transaction.plan?.plan_code ?? null,
            });
            planName = getPlan(plan)?.name ?? plan;

            if (!existing) {
              await db.billingEvent
                .create({
                  data: {
                    provider: "paystack",
                    eventId,
                    type: "charge.verify",
                    reference,
                    companyId: user.companyId,
                    payload: JSON.stringify(transaction),
                  },
                })
                .catch(() => null);
            }
          }
        }
      }
    } catch (err) {
      error = `Could not verify the Paystack payment: ${
        err instanceof Error ? err.message : String(err)
      }`;
    }
  }

  return (
    <div className="appv2-body">
      <div className="page">
        <header className="page-head">
          <h1>{error ? "Payment not applied" : "Billing updated"}</h1>
        </header>
        {error ? (
          <p className="error">{error}</p>
        ) : (
          <p className="small">
            {planName} is now active for {user.companyName}.
          </p>
        )}
        <p style={{ marginTop: 28 }}>
          <Link href="/settings/billing" className="btn">
            Back to billing
          </Link>
        </p>
      </div>
    </div>
  );
}
