import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verify GitHub's `X-Hub-Signature-256` header against the raw request body.
 *
 * Kept pure so the security-critical check can be unit-tested without the
 * database, Next runtime or a live webhook.
 */
export function verifyGithubSignature(
  rawBody: Buffer | string,
  signatureHeader: string | null | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;

  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const given = Buffer.from(signatureHeader.trim());
  const wanted = Buffer.from(expected);

  // timingSafeEqual requires equal lengths.
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Compute the header value for tests/tools that need to sign a payload. */
export function githubSignature(rawBody: Buffer | string, secret: string): string {
  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}
