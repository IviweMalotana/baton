/**
 * Pure validation helpers for company runtime configuration.
 *
 * Kept separate from the server action so they can be unit-tested without
 * Next.js, Prisma or a request context.
 */

export const AI_PROVIDERS = ["deepseek"] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** A preview template is valid when substituting placeholders yields a URL. */
export function isValidPreviewTemplate(template: string): boolean {
  const probe = template
    .replace(/\{branch\}/g, "MyLittleBA-preview")
    .replace(/\{repo\}/g, "acme/webapp")
    .replace(/\{repoName\}/g, "webapp");
  return !/\s/.test(probe) && isHttpUrl(probe);
}

/** Normalize `deepseek:model` (case-insensitive provider); null if unusable. */
export function normalizeModelRoute(raw: string): string | null {
  const match = /^([A-Za-z]+)\s*:\s*(\S+)$/.exec(raw.trim());
  if (!match) return null;
  const provider = match[1].toLowerCase();
  if (!(AI_PROVIDERS as readonly string[]).includes(provider)) return null;
  return `${provider}:${match[2]}`;
}

/** Validate a login path: relative (starts with /) or an absolute http(s) URL. */
export function isValidLoginPath(value: string): boolean {
  if (!value) return true;
  if (/\s/.test(value)) return false;
  if (value.startsWith("/")) return true;
  return isHttpUrl(value);
}
