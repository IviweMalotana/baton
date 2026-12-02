import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { can } from "@/lib/auth";
import { features } from "@/lib/env";
import { PLANS, getPlan, planCodeFor } from "@/lib/billing/plans";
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

export default async function BillingPage({
  searchParams,
}: {
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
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
    },
  });

  const current = getPlan(company?.plan ?? "explorer") ?? PLANS[0];
  const error =
    typeof searchParams?.error === "string" ? searchParams.error : null;

  return (
    <div className="page">
      <div className="small muted" style={{ marginBottom: 18 }}>
        <Link href="/settings">← Settings</Link>
      </div>

      <header className="page-head">
        <h1>Billing</h1>
        <Link href="/pricing" className="btn secondary small">
          Public pricing
        </Link>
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
            {company?.billingCurrentPeriodEnd
              ? ` · renews ${formatDate(company.billingCurrentPeriodEnd)}`
              : ""}
          </p>
          <p className="small muted">
            {company?.billingSubscriptionCode
              ? `Paystack subscription ${company.billingSubscriptionCode}`
              : "No active Paystack subscription."}
          </p>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Plans</h2>
          <span className="badge">{features.paystack ? "Paystack on" : "Paystack off"}</span>
        </div>
        <div className="panel-body">
          <div className="stack">
            {PLANS.map((plan) => {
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
                      <button className="btn small" type="submit" disabled={!code}>
                        {code ? "Choose" : "Plan code missing"}
                      </button>
                    </form>
                  ) : plan.contactOnly ? (
                    <Link href="/register?type=company" className="btn secondary small">
                      Talk to us
                    </Link>
                  ) : (
                    <span className="small muted">Included</span>
                  )}
                </div>
              );
            })}
          </div>
          {!features.paystack && (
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
