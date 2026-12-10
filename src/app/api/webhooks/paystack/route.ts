import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { activateCompanyPlan } from "@/lib/billing/apply";
import {
  forwardPaystackWebhook,
  parsePaystackMetadata,
  verifyPaystackSignature,
  type PaystackEvent,
} from "@/lib/billing/paystack";
import { isPlanKey, planKeyForCode } from "@/lib/billing/plans";
import { auditEvent } from "@/lib/audit";

/**
 * Paystack webhook.
 *
 * The endpoint is idempotent by event id. Paystack retries non-2xx responses, so
 * a handled event always returns 200. Only verified signatures are accepted.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGNATURE_HEADER = "x-paystack-signature";

/** Configured price for a plan, in Paystack minor units. */
function expectedAmountMinor(plan: string): number {
  const raw =
    plan === "pro"
      ? env.PAYSTACK_AMOUNT_PRO
      : plan === "team"
        ? env.PAYSTACK_AMOUNT_TEAM
        : plan === "business"
          ? env.PAYSTACK_AMOUNT_BUSINESS
          : "0";
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const secret = env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return NextResponse.json({ error: "paystack_not_configured" }, { status: 503 });
  }

  const rawBody = Buffer.from(await req.arrayBuffer());
  const signature = req.headers.get(SIGNATURE_HEADER);
  if (!verifyPaystackSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  // The Paystack account may be shared with another product that owns the
  // configured webhook. Mirror the verified event before local handling.
  await forwardPaystackWebhook(rawBody, signature);

  let event: PaystackEvent;
  try {
    event = JSON.parse(rawBody.toString("utf8")) as PaystackEvent;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const eventId = String(
    event.data?.id ??
      event.data?.reference ??
      createHash("sha256").update(rawBody).digest("hex")
  );

  const existing = await db.billingEvent.findUnique({
    where: { provider_eventId: { provider: "paystack", eventId } },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ ok: true, duplicate: true }, { status: 200 });
  }

  const data = event.data ?? {};
  const metadata = parsePaystackMetadata(data.metadata);
  const customerCode = data.customer?.customer_code ?? null;
  const subscriptionCode = data.subscription_code ?? null;
  const planCode = data.plan?.plan_code ?? null;
  const plan =
    (metadata.plan && isPlanKey(String(metadata.plan)) ? String(metadata.plan) : null) ??
    planKeyForCode(planCode);

  let companyId = metadata.companyId ? String(metadata.companyId) : null;

  if (!companyId && (customerCode || subscriptionCode)) {
    const company = await db.company.findFirst({
      where: {
        OR: [
          ...(customerCode ? [{ billingCustomerCode: customerCode }] : []),
          ...(subscriptionCode ? [{ billingSubscriptionCode: subscriptionCode }] : []),
        ],
      },
      select: { id: true },
    });
    companyId = company?.id ?? null;
  }

  try {
    if (event.event === "charge.success" && companyId && plan) {
      // Defence in depth: metadata is server-generated today, but the webhook is
      // the last place that decides a company is paid. Never activate a plan for
      // less than its configured price or in the wrong currency.
      const expected = expectedAmountMinor(plan);
      const paid = Number(data.amount);
      const currency = String(data.currency ?? "").toUpperCase();
      const wrongCurrency =
        Boolean(currency) && currency !== env.PAYSTACK_CURRENCY.toUpperCase();
      if (!Number.isFinite(paid) || paid < expected || wrongCurrency) {
        console.error(
          `[paystack-webhook] refusing activation for ${companyId}: paid=${data.amount} ${currency} expected>=${expected} ${env.PAYSTACK_CURRENCY}`
        );
        await auditEvent({
          companyId,
          action: "billing.mismatch",
          target: plan,
          metadata: {
            event: event.event,
            reference: data.reference ?? null,
            paid: data.amount ?? null,
            currency: currency || null,
            expected,
            expectedCurrency: env.PAYSTACK_CURRENCY,
          },
        }).catch(() => undefined);
      } else {
        await activateCompanyPlan({
          companyId,
          plan,
          customerCode,
          subscriptionCode,
          planCode,
        });
      }
    } else if (event.event === "subscription.create" && companyId && plan) {
      await activateCompanyPlan({
        companyId,
        plan,
        customerCode,
        subscriptionCode,
        planCode,
      });
    } else if (
      event.event === "subscription.disable" ||
      event.event === "subscription.not_renew"
    ) {
      await db.company.updateMany({
        where: companyId
          ? { id: companyId }
          : {
              OR: [
                ...(customerCode ? [{ billingCustomerCode: customerCode }] : []),
                ...(subscriptionCode ? [{ billingSubscriptionCode: subscriptionCode }] : []),
              ],
            },
        data: { billingStatus: "cancelled" },
      });
    } else if (event.event === "invoice.payment_failed") {
      await db.company.updateMany({
        where: companyId
          ? { id: companyId }
          : {
              OR: [
                ...(customerCode ? [{ billingCustomerCode: customerCode }] : []),
                ...(subscriptionCode ? [{ billingSubscriptionCode: subscriptionCode }] : []),
              ],
            },
        data: { billingStatus: "past_due" },
      });
    }

    await db.billingEvent.create({
      data: {
        provider: "paystack",
        eventId,
        type: event.event,
        reference: data.reference ?? null,
        companyId,
        payload: rawBody.toString("utf8"),
      },
    });
  } catch (err) {
    console.error("[paystack-webhook] handler failed", err);
    return NextResponse.json({ error: "webhook_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
