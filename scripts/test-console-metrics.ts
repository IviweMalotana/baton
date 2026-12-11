/**
 * Unit test for the platform console's metric parsing, totals and
 * server-to-server signature. Pure logic; no DB/network.
 *
 * Run: npx tsx scripts/test-console-metrics.ts
 */

import {
  parseProductMetrics,
  sumTotals,
  toZar,
  type ProductMetrics,
} from "../src/lib/console/types";
import {
  signMetricsRequest,
  verifyBearer,
  verifyMetricsRequest,
} from "../src/lib/console/signature";
import { isConsoleHost, requestHost } from "../src/lib/console/host";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    product: "MyLittleBA",
    version: 1,
    generatedAt: "2026-12-07T09:00:00.000Z",
    revenue: {
      currency: "ZAR",
      mrr: 1799,
      arr: 21588,
      activeSubscriptions: 1,
      pastDue: 0,
      trialing: 4,
      churned30d: null,
    },
    cost: {
      monthToDateUsd: 2.5,
      lifetimeUsd: 9,
      calls: 40,
      tokensIn: 1000,
      tokensOut: 500,
    },
    usage: { workspaces: 5, requests30d: 12 },
    pipeline: { awaitingApproval: 2 },
    health: { ok: true, checks: { database: true } },
    links: { app: "https://app.example" },
    ...overrides,
  };
}

function main() {
  console.log("\nconsole metrics\n");

  console.log("parse");
  const parsed = parseProductMetrics(payload());
  check("valid payload parses", parsed !== null);
  check("mrr is kept", parsed?.revenue.mrr === 1799);
  check("usage numbers are kept", parsed?.usage.requests30d === 12);
  check("unknown currency falls back to ZAR", parseProductMetrics(payload({ revenue: { ...payload().revenue, currency: "EUR" } }))?.revenue.currency === "ZAR");
  check("missing product is rejected", parseProductMetrics({ ...payload(), product: "" }) === null);
  check("missing revenue is rejected", parseProductMetrics({ ...payload(), revenue: null }) === null);
  check("non-finite mrr is rejected", parseProductMetrics(payload({ revenue: { ...payload().revenue, mrr: Number.NaN } })) === null);
  check("garbage is rejected", parseProductMetrics("nope") === null);
  check(
    "negative counts are clamped",
    parseProductMetrics(payload({ usage: { workspaces: -3 } }))?.usage.workspaces === 0
  );

  console.log("\ntotals");
  const usdProduct = parseProductMetrics({
    ...payload(),
    product: "sales",
    revenue: {
      currency: "USD",
      mrr: 100,
      arr: 1200,
      activeSubscriptions: 2,
      pastDue: 1,
      trialing: 0,
      churned30d: 0,
    },
    cost: {
      monthToDateUsd: 1,
      lifetimeUsd: 5,
      calls: 3,
      tokensIn: 10,
      tokensOut: 5,
    },
  }) as ProductMetrics;
  const zarProduct = parsed as ProductMetrics;
  const totals = sumTotals([zarProduct, usdProduct], 20);
  check("ZAR mrr is not converted", totals.mrrZar === 1799 + 2000);
  check("ARR is twelve months of MRR", totals.arrZar === (1799 + 2000) * 12);
  check("USD cost is converted", totals.costMonthToDateZar === (2.5 + 1) * 20);
  check("lifetime cost is converted", totals.costLifetimeZar === (9 + 5) * 20);
  check("contribution subtracts cost from MRR", totals.contributionZar === totals.mrrZar - totals.costMonthToDateZar);
  check("subscription counts add", totals.activeSubscriptions === 3 && totals.pastDue === 1);
  check("healthy products add", totals.healthyProducts === 2 && totals.products === 2);
  check("a bad rate is replaced by the default", sumTotals([zarProduct], Number.NaN).arrZar === 1799 * 12);
  check("toZar keeps ZAR", toZar(5, "ZAR", 20) === 5);

  console.log("\nsignature");
  const secret = "test-console-secret";
  const now = 1_800_000_000;
  const signature = signMetricsRequest({ secret, timestamp: now, path: "/api/internal/metrics" });
  check(
    "a fresh signed request verifies",
    verifyMetricsRequest({
      secret,
      timestamp: String(now),
      signature,
      path: "/api/internal/metrics",
      nowSeconds: now,
    }).ok
  );
  check(
    "a stale request is rejected",
    !verifyMetricsRequest({
      secret,
      timestamp: String(now - 301),
      signature: signMetricsRequest({ secret, timestamp: now - 301, path: "/api/internal/metrics" }),
      path: "/api/internal/metrics",
      nowSeconds: now,
    }).ok
  );
  check(
    "a tampered path is rejected",
    !verifyMetricsRequest({
      secret,
      timestamp: String(now),
      signature,
      path: "/api/internal/other",
      nowSeconds: now,
    }).ok
  );
  check(
    "a missing signature is rejected",
    !verifyMetricsRequest({ secret, timestamp: String(now), signature: null, path: "/api/internal/metrics", nowSeconds: now }).ok
  );
  check("the right bearer is accepted", verifyBearer(`Bearer ${secret}`, secret));
  check("a wrong bearer is rejected", !verifyBearer(`Bearer wrong`, secret));
  check("an empty secret never matches", !verifyBearer("Bearer ", ""));

  console.log("\nhost");
  // The console host has no built-in default; set it the way a deployment
  // would, then check matching rules.
  process.env.CONSOLE_HOST = "admin.bedifferentpackaging.com";
  check("the configured console host matches", isConsoleHost("admin.bedifferentpackaging.com"));
  check("a port is ignored", isConsoleHost("admin.bedifferentpackaging.com:3000"));
  check("case is ignored", isConsoleHost("ADMIN.bedifferentpackaging.com"));
  check("another host does not match", !isConsoleHost("app.bedifferentpackaging.com"));
  check("a missing host does not match", !isConsoleHost(null));
  check("requestHost strips the port", requestHost("example.com:8080") === "example.com");

  console.log(failures === 0 ? "\nconsole metrics: ok\n" : `\nconsole metrics: ${failures} failure(s)\n`);
  if (failures > 0) process.exit(1);
}

main();
