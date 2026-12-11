/**
 * Centralized environment access. Keeps `process.env` lookups in one place and
 * makes it obvious which features degrade gracefully when a secret is missing.
 */

const PRODUCTION = process.env.NODE_ENV === "production";

/**
 * In production a missing AUTH_SECRET is fatal: the session JWT and the
 * at-rest encryption key are both derived from it. Outside production we keep a
 * fixed development value so local work and tests stay frictionless.
 */
const AUTH_SECRET =
  process.env.AUTH_SECRET?.trim() || (PRODUCTION ? "" : "dev-insecure-secret-change-me");

export const env = {
  APP_URL: process.env.APP_URL ?? "http://localhost:3000",
  AUTH_SECRET,
  // Separate key material for secrets at rest. Optional: when absent, the v2
  // encryption key is derived from AUTH_SECRET with a distinct label.
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY ?? "",
  // The public demo is opt-in in production (DEMO_MODE=1) and always available
  // outside it.
  DEMO_MODE: process.env.DEMO_MODE === "1",
  // Comma-separated emails that can access /admin without a DB flag.
  PLATFORM_ADMIN_EMAILS: process.env.PLATFORM_ADMIN_EMAILS ?? "",

  GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID ?? "",
  GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET ?? "",
  // Shared secret configured on the repo webhook; verifies X-Hub-Signature-256.
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET ?? "",

  // Text generation. DeepSeek is the only configured provider for now and
  // powers every agent, including the builder and code reviewer.
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY ?? "",
  DEEPSEEK_MODEL: process.env.DEEPSEEK_MODEL ?? "deepseek-flash",
  DEEPSEEK_BASE_URL: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",
  // Cost model for the admin back office: micro-USD per one million tokens.
  // Defaults are DeepSeek's list prices; override when the model or pricing
  // changes. Cached input is the discounted prompt-cache-hit rate.
  DEEPSEEK_PRICE_INPUT: process.env.DEEPSEEK_PRICE_INPUT ?? "270000",
  DEEPSEEK_PRICE_CACHED_INPUT: process.env.DEEPSEEK_PRICE_CACHED_INPUT ?? "70000",
  DEEPSEEK_PRICE_OUTPUT: process.env.DEEPSEEK_PRICE_OUTPUT ?? "1100000",
  // Used only to compare AI cost (USD) with subscription revenue (ZAR) on the
  // admin page. Set it to the rate the business actually budgets with.
  USD_ZAR_RATE: process.env.USD_ZAR_RATE ?? "18.5",

  // Live stakeholder capture. The browser never sees this key: audio is streamed
  // to the server-side proxy at /api/deepgram/stream.
  DEEPGRAM_API_KEY: process.env.DEEPGRAM_API_KEY ?? "",
  DEEPGRAM_MODEL: process.env.DEEPGRAM_MODEL ?? "nova-3",

  // Paystack billing. Plan codes are created in the Paystack dashboard; amounts
  // are minor units (cents/kobo) matching PAYSTACK_CURRENCY.
  PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY ?? "",
  PAYSTACK_PUBLIC_KEY: process.env.PAYSTACK_PUBLIC_KEY ?? "",
  PAYSTACK_CURRENCY: process.env.PAYSTACK_CURRENCY ?? "USD",
  PAYSTACK_PLAN_PRO: process.env.PAYSTACK_PLAN_PRO ?? "",
  PAYSTACK_PLAN_TEAM: process.env.PAYSTACK_PLAN_TEAM ?? "",
  PAYSTACK_PLAN_BUSINESS: process.env.PAYSTACK_PLAN_BUSINESS ?? "",
  PAYSTACK_AMOUNT_PRO: process.env.PAYSTACK_AMOUNT_PRO ?? "179900",
  PAYSTACK_AMOUNT_TEAM: process.env.PAYSTACK_AMOUNT_TEAM ?? "49900",
  PAYSTACK_AMOUNT_BUSINESS: process.env.PAYSTACK_AMOUNT_BUSINESS ?? "149900",
  // Shared-account relay: when another product owns the Paystack webhook, MyLittleBA
  // receives it, verifies the signature, mirrors it here and forwards the raw
  // body so the other product keeps working.
  PAYSTACK_FORWARD_WEBHOOK_URL: process.env.PAYSTACK_FORWARD_WEBHOOK_URL ?? "",

  // Platform console. Each product exposes a read-only aggregate metrics
  // endpoint guarded by its own secret; the console pulls them on a schedule.
  // Secrets are server-only and never prefixed with NEXT_PUBLIC_.
  CONSOLE_METRICS_SECRET: process.env.CONSOLE_METRICS_SECRET ?? "",
  CONSOLE_CRON_SECRET: process.env.CONSOLE_CRON_SECRET ?? "",
  // Shared secret for the console's single sign-on handoff. Every product
  // verifies the same short-lived ticket, so the owner signs in once at the
  // console and each product opens with its own session.
  CONSOLE_SSO_SECRET: process.env.CONSOLE_SSO_SECRET ?? "",
  // Preferred: a product-specific SSO secret, so one leaked product cannot
  // mint tickets for the others. Falls back to the shared secret for rollouts.
  CONSOLE_SSO_SECRET_MyLittleBA: process.env.CONSOLE_SSO_SECRET_MyLittleBA ?? "",
  // Hostname that serves the console through the middleware rewrite. Empty
  // means the console is only reachable at /console (no host rewrite). Set it
  // explicitly per environment; there is no production default.
  CONSOLE_HOST: process.env.CONSOLE_HOST ?? "",
  BDP_METRICS_URL:
    process.env.BDP_METRICS_URL ??
    "https://api.bedifferentpackaging.com/api/internal/metrics",
  BDP_METRICS_SECRET: process.env.BDP_METRICS_SECRET ?? "",
  BDP_API_URL: process.env.BDP_API_URL ?? "https://api.bedifferentpackaging.com",
  BDP_APP_URL:
    process.env.BDP_APP_URL ?? "https://bdp.bedifferentpackaging.com",
  BDP_ADMIN_URL:
    process.env.BDP_ADMIN_URL ?? "https://bdp.bedifferentpackaging.com",
  SALES_METRICS_URL:
    process.env.SALES_METRICS_URL ??
    "https://sales.bedifferentpackaging.com/api/internal/metrics",
  SALES_METRICS_SECRET: process.env.SALES_METRICS_SECRET ?? "",
  SALES_APP_URL:
    process.env.SALES_APP_URL ?? "https://sales.bedifferentpackaging.com",
  // The BA app itself, linked from the console. Kept absolute so the link still
  // works when the console is served from the admin host.
  BA_APP_URL: process.env.BA_APP_URL ?? "https://app.bedifferentpackaging.com",
  // Convert USD figures before summing across products. MyLittleBA already exposes
  // this as USD_ZAR_RATE; the console reuses it rather than a second rate.
  CONSOLE_USD_ZAR_RATE:
    process.env.CONSOLE_USD_ZAR_RATE ?? process.env.USD_ZAR_RATE ?? "18.5",
};

export const features = {
  /** GitHub OAuth is only usable when the OAuth app credentials are present. */
  github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
  /** Inbound GitHub webhooks are only accepted when the shared secret is set. */
  githubWebhook: Boolean(env.GITHUB_WEBHOOK_SECRET),
  deepseek: Boolean(env.DEEPSEEK_API_KEY),
  /** Any text provider. Agents use this gate, not a specific vendor. */
  ai: Boolean(env.DEEPSEEK_API_KEY),
  /** Live transcription of the stakeholder conversation. */
  deepgram: Boolean(env.DEEPGRAM_API_KEY),
  /** Paystack checkout is usable only when a secret key is configured. */
  paystack: Boolean(env.PAYSTACK_SECRET_KEY),
};

/** True when the public demo workspace may be entered or signed into. */
export function demoEnabled(): boolean {
  return env.DEMO_MODE || !PRODUCTION;
}

/**
 * Fail fast on a production boot with missing or weak security configuration.
 *
 * Called from instrumentation (server start), never from the module scope: the
 * build also runs with NODE_ENV=production and must not need runtime secrets.
 */
export function assertProductionSecrets(): void {
  if (!PRODUCTION) return;
  const problems: string[] = [];
  if (env.AUTH_SECRET.length < 32) {
    problems.push(
      "AUTH_SECRET must be set to at least 32 characters (session signing and at-rest encryption depend on it)."
    );
  }
  if (env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length < 32) {
    problems.push("ENCRYPTION_KEY must be at least 32 characters when set.");
  }
  if (problems.length > 0) {
    throw new Error(`Insecure production configuration:\n- ${problems.join("\n- ")}`);
  }
}
