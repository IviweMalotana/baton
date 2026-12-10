import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { can } from "@/lib/auth";
import { PLANS, PUBLIC_PLANS, getPlan, planCodeFor } from "@/lib/billing/plans";
import { verifyPaystackKey } from "@/lib/billing/paystack";
import {
  formatLimit,
  getEntitlements,
  premiumPackCount,
  usageForCompany,
  type PlanLimit,
} from "@/lib/billing/entitlements";
import {
  parseMethodologySelection,
  resolveMethodology,
} from "@/lib/methodology/catalog";
import { startCheckout } from "@/app/actions/billing";

export const dynamic = "force-dynamic";

function formatDate(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function UsageRow({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: PlanLimit;
}) {
  const over = limit !== null && used > limit;
  return (
    <div className="row" style={{ justifyContent: "space-between" }}>
      <span>{label}</span>
      <span className="small">
        <strong>{used}</strong>
        <span className="muted"> / {formatLimit(limit)}</span>
        {over && <span className="badge"> over</span>}
      </span>
    </div>
  );
}

export default async function BillingPage(
  props: {
    searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  const manage = can.manageCompany(user.role);
  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: {
      name: true,
      plan: true,
      billingStatus: true,
      billingCurrentPeriodEnd: true,
      billingSubscriptionCode: true,
      methodologyConfig: true,
    },
  });

  const current = getPlan(company?.plan ?? "explorer") ?? PLANS[0];
  const entitlements = getEntitlements(company?.plan);
  const usage = await usageForCompany(user.companyId);
  const resolvedMethodology = resolveMethodology(
    parseMethodologySelection(company?.methodologyConfig)
  );
  const premiumPacksUsed = premiumPackCount(resolvedMethodology);

  const error =
    typeof searchParams?.error === "string" ? searchParams.error : null;
  const paystackStatus = await verifyPaystackKey();

  return (
    <div className="page">
      <div className="small muted" style={{ marginBottom: 18 }}>
        <Link href="/settings">← Settings</Link>
      </div>

      <header className="page-head">
        <h1>Billing</h1>
        <div className="row" style={{ gap: 10 }}>
          {entitlements.auditAccess && (
            <Link href="/settings/audit" className="btn secondary small">
              Audit log
            </Link>
          )}
          <Link href="/pricing" className="btn secondary small">
            Public pricing
          </Link>
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      <section className="panel">
        <div className="panel-head">
          <h2>Current plan</h2>
          <span className={`badge ${company?.billingStatus === "active" ? "ok" : ""}`}>
            {company?.billingStatus ?? "inactive"}
          </span>
        </div>
        <div className="panel-body">
          <p style={{ fontSize: 24 }}>{current.name}</p>
          <p className="small muted">
            {current.priceLabel} · {current.cadence}
          </p>
          <p className="small muted">
            {company?.billingCurrentPeriodEnd
              ? `Renews ${formatDate(company.billingCurrentPeriodEnd)}`
              : "No renewal date on file"}
          </p>
          <p className="small muted">
            {company?.billingSubscriptionCode
              ? `Paystack subscription ${company.billingSubscriptionCode}`
              : "No active Paystack subscription."}
          </p>

          <p className="small" style={{ marginTop: 18 }}>
            Included
          </p>
          <ul className="small muted" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {entitlements.included.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Usage</h2>
          <span className="small muted">Requests reset on the 1st</span>
        </div>
        <div className="panel-body">
          <div className="stack" style={{ gap: 10 }}>
            <UsageRow label="Seats" used={usage.seats} limit={entitlements.maxSeats} />
            <UsageRow
              label="Requests this month"
              used={usage.requestsThisMonth}
              limit={entitlements.requestsPerMonth}
            />
            <UsageRow
              label="Projects"
              used={usage.projects}
              limit={entitlements.maxProjects}
            />
            <UsageRow
              label="Premium methodology packs"
              used={premiumPacksUsed}
              limit={entitlements.premiumPacks}
            />
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span>Connected repositories</span>
              <span className="small">
                <strong>{usage.repos}</strong>
                <span className="muted"> connected</span>
              </span>
            </div>
          </div>
          {premiumPacksUsed > 0 && (
            <p className="small muted" style={{ marginTop: 16 }}>
              Current stack: {resolvedMethodology.label}.
            </p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Plans</h2>
          <span className={`badge ${paystackStatus === "ok" ? "ok" : paystackStatus === "invalid" ? "bug" : ""}`}>
            {paystackStatus === "ok"
              ? "Paystack connected"
              : paystackStatus === "invalid"
                ? "Paystack key rejected"
                : "Paystack off"}
          </span>
        </div>
        <div className="panel-body">
          <div className="stack">
            {PUBLIC_PLANS.map((plan) => {
              const active = plan.key === current.key;
              const canCheckout = plan.paid && !plan.contactOnly;
              const code = planCodeFor(plan.key);
              return (
                <div key={plan.key} className="row" style={{ gap: 18, alignItems: "baseline" }}>
                  <div style={{ minWidth: 140 }}>
                    <strong>{plan.name}</strong>
                    <div className="small muted">
                      {plan.priceLabel} · {plan.cadence}
                    </div>
                  </div>
                  <div className="small muted" style={{ flex: 1 }}>
                    {plan.seats} · {plan.requests} · {plan.includes.join(" · ")}
                  </div>
                  {active ? (
                    <span className="badge ok">Current</span>
                  ) : canCheckout && manage ? (
                    <form action={startCheckout}>
                      <input type="hidden" name="plan" value={plan.key} />
                      <button
                        className="btn small"
                        type="submit"
                        disabled={!code || paystackStatus !== "ok"}
                      >
                        {!code
                          ? "Plan code missing"
                          : paystackStatus !== "ok"
                            ? "Payments unavailable"
                            : `Choose ${plan.name}`}
                      </button>
                    </form>
                  ) : plan.contactOnly ? (
                    <Link href="/settings" className="btn secondary small">
                      Contact
                    </Link>
                  ) : (
                    <span className="small muted">Included</span>
                  )}
                </div>
              );
            })}
          </div>
          {paystackStatus === "invalid" && (
            <p className="small" style={{ marginTop: 18 }}>
              The Paystack secret key on this deployment is not accepted by
              Paystack (invalid or rotated). Replace{" "}
              <span className="mono">PAYSTACK_SECRET_KEY</span> with a live key
              from the Paystack dashboard. Checkout stays disabled until then.
            </p>
          )}
          {paystackStatus === "unconfigured" && (
            <p className="small muted" style={{ marginTop: 18 }}>
              Set <span className="mono">PAYSTACK_SECRET_KEY</span> and the
              Paystack plan codes on the host to enable checkout.
            </p>
          )}
          {manage && (
            <p className="small muted" style={{ marginTop: 18 }}>
              Checkout and subscription changes are handled by Paystack. A
              successful payment is only applied after server-side verification.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
