import { db } from "../db";
import { gatherMyLittleBAMetrics } from "./mylittleba-metrics";
import { consoleProducts, type ConsoleProduct } from "./products";
import { signMetricsRequest } from "./signature";
import { parseProductMetrics, type ProductMetrics } from "./types";

/**
 * Pull every product's aggregate metrics and persist one row per product per
 * UTC day. External products are read over HTTP only; the console never
 * connects to another product's database.
 */

export interface CollectResult {
  id: string;
  name: string;
  ok: boolean;
  error?: string;
  metrics?: ProductMetrics;
}

function utcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
}

async function fetchProduct(product: ConsoleProduct): Promise<ProductMetrics> {
  if (!product.metricsUrl) throw new Error("not configured");
  if (!product.secret) throw new Error("metrics secret not configured");

  const url = new URL(product.metricsUrl);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signMetricsRequest({
    secret: product.secret,
    timestamp,
    path: url.pathname,
  });

  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${product.secret}`,
      "x-console-timestamp": String(timestamp),
      "x-console-signature": signature,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const metrics = parseProductMetrics(await response.json());
  if (!metrics) throw new Error("invalid metrics payload");
  if (metrics.product !== product.id) {
    throw new Error(`product mismatch: ${metrics.product}`);
  }
  return metrics;
}

export async function collectAll(now = new Date()): Promise<CollectResult[]> {
  const products = consoleProducts();

  const results = await Promise.all(
    products.map(async (product): Promise<CollectResult> => {
      try {
        const metrics =
          product.id === "MyLittleBA"
            ? await gatherMyLittleBAMetrics(now)
            : await fetchProduct(product);
        return { id: product.id, name: product.name, ok: true, metrics };
      } catch (error) {
        return {
          id: product.id,
          name: product.name,
          ok: false,
          error: (error as Error).message || "collection failed",
        };
      }
    })
  );

  const day = utcDay(now);
  await Promise.all(
    results.map((result) =>
      db.productSnapshot.upsert({
        where: { product_day: { product: result.id, day } },
        create: {
          product: result.id,
          day,
          capturedAt: now,
          ok: result.ok,
          error: result.error ?? null,
          payload: JSON.stringify(result.metrics ?? {}),
        },
        update: {
          capturedAt: now,
          ok: result.ok,
          error: result.error ?? null,
          payload: JSON.stringify(result.metrics ?? {}),
        },
      })
    )
  );

  return results;
}

export interface SnapshotRow {
  product: string;
  day: string;
  capturedAt: string;
  ok: boolean;
  error: string | null;
  metrics: ProductMetrics | null;
}

export async function snapshotsSince(days: number): Promise<SnapshotRow[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await db.productSnapshot.findMany({
    where: { day: { gte: since } },
    orderBy: [{ day: "asc" }, { product: "asc" }],
  });

  return rows.map((row) => ({
    product: row.product,
    day: row.day.toISOString().slice(0, 10),
    capturedAt: row.capturedAt.toISOString(),
    ok: row.ok,
    error: row.error,
    metrics: row.ok ? parseProductMetrics(safeParse(row.payload)) : null,
  }));
}

export function latestSnapshots(rows: SnapshotRow[]): SnapshotRow[] {
  const latest = new Map<string, SnapshotRow>();
  for (const row of rows) {
    const current = latest.get(row.product);
    if (!current || row.day > current.day) latest.set(row.product, row);
  }
  return [...latest.values()];
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
