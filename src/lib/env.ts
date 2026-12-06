/**
 * Centralized environment access. Keeps `process.env` lookups in one place and
 * makes it obvious which features degrade gracefully when a secret is missing.
 */

export const env = {
  APP_URL: process.env.APP_URL ?? "http://localhost:3000",
  AUTH_SECRET: process.env.AUTH_SECRET ?? "dev-insecure-secret-change-me",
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
  // Shared-account relay: when another product owns the Paystack webhook, Baton
  // receives it, verifies the signature, mirrors it here and forwards the raw
  // body so the other product keeps working.
  PAYSTACK_FORWARD_WEBHOOK_URL: process.env.PAYSTACK_FORWARD_WEBHOOK_URL ?? "",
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
