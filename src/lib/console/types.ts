/**
 * The platform console's shared metric shape.
 *
 * Every product returns this from its own `/api/internal/metrics` endpoint.
 * Keep it aggregate-only: no emails, customer names, tokens or provider
 * payloads. The console stores the JSON verbatim in `ProductSnapshot`.
 */

export type Currency = "ZAR" | "USD";

export interface RevenueBlock {
  currency: Currency;
  /** Recurring revenue per month, in the major unit of `currency`. */
  mrr: number;
  arr: number;
  activeSubscriptions: number;
  pastDue: number;
  /** Workspaces on a free/trial plan. */
  trialing: number;
  /** Cancellations in the last 30 days, or null when the product cannot know. */
  churned30d: number | null;
}

export interface CostBlock {
  /** Estimated provider spend, in USD. A budget figure, not an invoice. */
  monthToDateUsd: number;
  lifetimeUsd: number;
  calls: number;
  tokensIn: number;
  tokensOut: number;
}

export interface HealthBlock {
  ok: boolean;
  checks: Record<string, boolean>;
}

export interface ProductMetrics {
  product: string;
  version: number;
  generatedAt: string;
  revenue: RevenueBlock;
  cost: CostBlock;
  usage: Record<string, number>;
  pipeline: Record<string, number>;
  health: HealthBlock;
  links: { app?: string; admin?: string };
}

export interface ConsoleTotals {
  mrrZar: number;
  arrZar: number;
  costMonthToDateZar: number;
  costLifetimeZar: number;
  contributionZar: number;
  activeSubscriptions: number;
  pastDue: number;
  trialing: number;
  healthyProducts: number;
  products: number;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function int(value: unknown, fallback = 0): number {
  const parsed = num(value);
  return parsed === null ? fallback : Math.max(0, Math.trunc(parsed));
}

function currency(value: unknown): Currency {
  return value === "USD" ? "USD" : "ZAR";
}

/**
 * Accept only a complete, finite payload. A malformed product response must be
 * stored as an error, never half-rendered as if it were real money.
 */
export function parseProductMetrics(value: unknown): ProductMetrics | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.product !== "string" || !row.product) return null;
  if (num(row.version) === null) return null;
  if (typeof row.generatedAt !== "string" || Number.isNaN(Date.parse(row.generatedAt))) {
    return null;
  }

  const revenue = row.revenue as Record<string, unknown> | undefined;
  const cost = row.cost as Record<string, unknown> | undefined;
  const health = row.health as Record<string, unknown> | undefined;
  if (!revenue || !cost || !health) return null;

  const mrr = num(revenue.mrr);
  const arr = num(revenue.arr);
  if (mrr === null || arr === null) return null;

  const checks: Record<string, boolean> = {};
  if (health.checks && typeof health.checks === "object") {
    for (const [key, flag] of Object.entries(health.checks)) {
      if (typeof flag === "boolean") checks[key] = flag;
    }
  }

  const usage: Record<string, number> = {};
  if (row.usage && typeof row.usage === "object") {
    for (const [key, entry] of Object.entries(row.usage)) {
      const parsed = num(entry);
      if (parsed !== null) usage[key] = Math.max(0, parsed);
    }
  }

  const pipeline: Record<string, number> = {};
  if (row.pipeline && typeof row.pipeline === "object") {
    for (const [key, entry] of Object.entries(row.pipeline)) {
      const parsed = num(entry);
      if (parsed !== null) pipeline[key] = Math.max(0, parsed);
    }
  }

  const links = (row.links ?? {}) as Record<string, unknown>;

  return {
    product: row.product,
    version: int(row.version, 1),
    generatedAt: row.generatedAt,
    revenue: {
      currency: currency(revenue.currency),
      mrr,
      arr,
      activeSubscriptions: int(revenue.activeSubscriptions),
      pastDue: int(revenue.pastDue),
      trialing: int(revenue.trialing),
      churned30d: num(revenue.churned30d),
    },
    cost: {
      monthToDateUsd: Math.max(0, num(cost.monthToDateUsd) ?? 0),
      lifetimeUsd: Math.max(0, num(cost.lifetimeUsd) ?? 0),
      calls: int(cost.calls),
      tokensIn: int(cost.tokensIn),
      tokensOut: int(cost.tokensOut),
    },
    usage,
    pipeline,
    health: {
      ok: Boolean(health.ok),
      checks,
    },
    links: {
      app: typeof links.app === "string" ? links.app : undefined,
      admin: typeof links.admin === "string" ? links.admin : undefined,
    },
  };
}

export function toZar(amount: number, from: Currency, usdZarRate: number): number {
  if (from === "ZAR") return amount;
  return amount * usdZarRate;
}

export function sumTotals(
  products: ProductMetrics[],
  usdZarRate: number
): ConsoleTotals {
  const safeRate =
    Number.isFinite(usdZarRate) && usdZarRate > 0 ? usdZarRate : 18.5;

  let mrrZar = 0;
  let costMonthToDateZar = 0;
  let costLifetimeZar = 0;
  let activeSubscriptions = 0;
  let pastDue = 0;
  let trialing = 0;
  let healthyProducts = 0;

  for (const product of products) {
    mrrZar += toZar(product.revenue.mrr, product.revenue.currency, safeRate);
    costMonthToDateZar += product.cost.monthToDateUsd * safeRate;
    costLifetimeZar += product.cost.lifetimeUsd * safeRate;
    activeSubscriptions += product.revenue.activeSubscriptions;
    pastDue += product.revenue.pastDue;
    trialing += product.revenue.trialing;
    if (product.health.ok) healthyProducts += 1;
  }

  return {
    mrrZar,
    arrZar: mrrZar * 12,
    costMonthToDateZar,
    costLifetimeZar,
    contributionZar: mrrZar - costMonthToDateZar,
    activeSubscriptions,
    pastDue,
    trialing,
    healthyProducts,
    products: products.length,
  };
}
