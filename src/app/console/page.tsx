import { notFound } from "next/navigation";
import { requireUser } from "@/lib/guards";
import { env } from "@/lib/env";
import { refreshConsole } from "@/app/actions/console";
import { latestSnapshots, snapshotsSince, type SnapshotRow } from "@/lib/console/collect";
import { consoleProducts } from "@/lib/console/products";
import { sumTotals, type ProductMetrics } from "@/lib/console/types";

export const dynamic = "force-dynamic";

function zar(value: number): string {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(value);
}

function nativeMoney(value: number, currency: string): string {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "ZAR" ? 0 : 2,
  }).format(value);
}

function usd(value: number): string {
  return `$${value.toFixed(value < 1 ? 3 : 2)}`;
}

function number(value: number): string {
  return value.toLocaleString("en-ZA");
}

function usageSummary(metrics: ProductMetrics): string {
  const entries: string[] = [];
  const labels: Array<[string, string]> = [
    ["workspaces", "workspaces"],
    ["activeWorkspaces", "active"],
    ["members", "members"],
    ["requests30d", "requests"],
    ["orders30d", "orders"],
    ["sessions30d", "sessions"],
    ["minutes30d", "minutes"],
  ];
  for (const [key, label] of labels) {
    const value = metrics.usage[key];
    if (typeof value === "number" && value > 0) {
      entries.push(`${number(value)} ${label}`);
    }
    if (entries.length >= 3) break;
  }
  return entries.length > 0 ? entries.join(" / ") : "No activity recorded";
}

function lastCapturedAt(rows: SnapshotRow[]): string | null {
  if (rows.length === 0) return null;
  return rows.reduce((latest, row) => (row.capturedAt > latest ? row.capturedAt : latest), rows[0].capturedAt);
}

export default async function ConsolePage() {
  const user = await requireUser();
  if (!user.isPlatformAdmin) notFound();

  const history = await snapshotsSince(30);
  const latest = latestSnapshots(history);
  const byProduct = new Map(latest.map((row) => [row.product, row]));
  const metrics = latest
    .map((row) => row.metrics)
    .filter((row): row is ProductMetrics => row !== null);

  const usdZar = Number(env.CONSOLE_USD_ZAR_RATE);
  const totals = sumTotals(metrics, usdZar);
  const capturedAt = lastCapturedAt(latest);

  return (
    <div className="appv2">
      <main className="appv2-body">
        <header className="page-head">
          <div>
            <p className="eyebrow">Platform</p>
            <h1>Console</h1>
            <p className="lede" style={{ marginTop: 8 }}>
              Every product, one set of numbers. Aggregates only; each product
              keeps its own database and login.
            </p>
          </div>
          <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
            <a
              className="small muted"
              href={`${env.BA_APP_URL.replace(/\/$/, "")}/admin`}
            >
              Baton admin
            </a>
            <a className="small muted" href={env.BA_APP_URL}>
              BA app
            </a>
            <form action={refreshConsole}>
              <button className="btn small" type="submit">
                Refresh
              </button>
            </form>
          </div>
        </header>

        <section>
          <div className="admin-stats">
            <div className="admin-stat">
              <span className="small muted">MRR (ZAR)</span>
              <strong>{zar(totals.mrrZar)}</strong>
            </div>
            <div className="admin-stat">
              <span className="small muted">ARR</span>
              <strong>{zar(totals.arrZar)}</strong>
            </div>
            <div className="admin-stat">
              <span className="small muted">AI cost, MTD</span>
              <strong>{zar(totals.costMonthToDateZar)}</strong>
            </div>
            <div className="admin-stat">
              <span className="small muted">Contribution</span>
              <strong>{zar(totals.contributionZar)}</strong>
            </div>
            <div className="admin-stat">
              <span className="small muted">Active / past due / free</span>
              <strong>
                {number(totals.activeSubscriptions)} / {number(totals.pastDue)} /{" "}
                {number(totals.trialing)}
              </strong>
            </div>
            <div className="admin-stat">
              <span className="small muted">Products healthy</span>
              <strong>
                {totals.healthyProducts} / {totals.products}
              </strong>
            </div>
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            USD figures are converted at {env.CONSOLE_USD_ZAR_RATE} ZAR/USD
            (<code>CONSOLE_USD_ZAR_RATE</code>). AI cost is an estimate from
            token and minute pricing, not an invoice. Hosting and third-party
            APIs are excluded.
          </p>
          {capturedAt && (
            <p className="small muted">
              Last capture {new Date(capturedAt).toLocaleString("en-ZA")}.
            </p>
          )}
        </section>

        <section style={{ marginTop: 40 }}>
          <div className="panel-head">
            <h2>Products</h2>
            <span className="badge">{consoleProducts().length}</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>MRR</th>
                  <th>AI cost MTD</th>
                  <th>Usage</th>
                  <th>Status</th>
                  <th>Open</th>
                </tr>
              </thead>
              <tbody>
                {consoleProducts().map((product) => {
                  const row = byProduct.get(product.id);
                  const productMetrics = row?.metrics ?? null;
                  return (
                    <tr key={product.id}>
                      <td>
                        <strong>{product.name}</strong>
                        <div className="small muted">{product.description}</div>
                      </td>
                      <td>
                        {productMetrics
                          ? `${nativeMoney(
                              productMetrics.revenue.mrr,
                              productMetrics.revenue.currency
                            )} / mo`
                          : "\u2014"}
                      </td>
                      <td>
                        {productMetrics
                          ? `${usd(productMetrics.cost.monthToDateUsd)} (${number(
                              productMetrics.cost.calls
                            )} calls)`
                          : "\u2014"}
                      </td>
                      <td className="small">
                        {productMetrics ? usageSummary(productMetrics) : "\u2014"}
                      </td>
                      <td className="small">
                        {row ? (
                          row.ok && productMetrics ? (
                            <span style={{ color: "#2f6b3a" }}>Live</span>
                          ) : (
                            <span style={{ color: "#8a3b2e" }}>
                              {row.error ?? "No metrics"}
                            </span>
                          )
                        ) : (
                          <span className="muted">Not captured</span>
                        )}
                      </td>
                      <td className="small">
                        <a href={product.appUrl} target="_blank" rel="noreferrer">
                          App
                        </a>
                        {product.adminUrl && (
                          <>
                            {" / "}
                            <a
                              href={product.adminUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Admin
                            </a>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 12 }}>
            BDP and Sales show their last stored snapshot. Until their metrics
            secrets are set, they report &ldquo;not configured&rdquo; rather
            than blocking the page. The scheduled job calls{" "}
            <code>/api/console/snapshot</code>.
          </p>
        </section>
      </main>
    </div>
  );
}
