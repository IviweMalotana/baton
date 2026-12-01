/**
 * Centralized environment access. Keeps `process.env` lookups in one place and
 * makes it obvious which features degrade gracefully when a secret is missing.
 */

export const env = {
  APP_URL: process.env.APP_URL ?? "http://localhost:3000",
  AUTH_SECRET: process.env.AUTH_SECRET ?? "dev-insecure-secret-change-me",

  GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID ?? "",
  GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET ?? "",
  // Shared secret configured on the repo webhook; verifies X-Hub-Signature-256.
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET ?? "",

  // Text generation. DeepSeek is the only configured provider for now and
  // powers every agent, including the builder and code reviewer.
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY ?? "",
  DEEPSEEK_MODEL: process.env.DEEPSEEK_MODEL ?? "deepseek-flash",
  DEEPSEEK_BASE_URL: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",

  // Live stakeholder capture. The browser never sees this key: audio is streamed
  // to the server-side proxy at /api/deepgram/stream.
  DEEPGRAM_API_KEY: process.env.DEEPGRAM_API_KEY ?? "",
  DEEPGRAM_MODEL: process.env.DEEPGRAM_MODEL ?? "nova-3",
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
};
