import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Console-to-product authentication.
 *
 * A shared bearer secret alone would let a captured request be replayed
 * forever. The caller also signs `timestamp + "." + path`, so the product can
 * reject anything older than a few minutes. Both sides compare in constant
 * time.
 */

export const MAX_SKEW_SECONDS = 300;

export function signMetricsRequest(input: {
  secret: string;
  timestamp: number;
  path: string;
}): string {
  return createHmac("sha256", input.secret)
    .update(`${input.timestamp}.${input.path}`)
    .digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyMetricsRequest(input: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  path: string;
  nowSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.secret) return { ok: false, reason: "not configured" };
  if (!input.timestamp || !input.signature) {
    return { ok: false, reason: "missing signature" };
  }

  const timestamp = Number(input.timestamp);
  if (!Number.isFinite(timestamp)) {
    return { ok: false, reason: "invalid timestamp" };
  }

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "stale timestamp" };
  }

  const expected = signMetricsRequest({
    secret: input.secret,
    timestamp,
    path: input.path,
  });

  return safeEqual(expected, input.signature)
    ? { ok: true }
    : { ok: false, reason: "bad signature" };
}

/** Constant-time check for a plain bearer token (the cron endpoint). */
export function verifyBearer(header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return safeEqual(header.slice(prefix.length), secret);
}
