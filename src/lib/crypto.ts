import crypto from "crypto";
import { env } from "./env";

/**
 * Symmetric encryption for secrets stored at rest (GitHub tokens, Jira API
 * tokens, QA passwords, share tokens).
 *
 * AES-256-GCM. Two key generations are supported:
 *   enc:v1: derived from AUTH_SECRET (legacy, read-only)
 *   enc:v2: derived from ENCRYPTION_KEY when set, else AUTH_SECRET with a
 *           distinct label, so encryption key material is not the same bytes
 *           as the session-signing secret.
 *
 * New writes always use v2. Decryption falls back to v1 and to legacy
 * plaintext, so the migration is automatic and needs no backfill.
 */

const V1_PREFIX = "enc:v1:";
const V2_PREFIX = "enc:v2:";

const v1Key = crypto.createHash("sha256").update(env.AUTH_SECRET).digest();
const v2Key = crypto
  .createHash("sha256")
  .update(env.ENCRYPTION_KEY ? `baton-enc:${env.ENCRYPTION_KEY}` : `${env.AUTH_SECRET}|baton-enc:v2`)
  .digest();

function encryptWith(prefix: string, key: Buffer, plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return prefix + Buffer.concat([iv, tag, ct]).toString("base64");
}

function decryptWith(prefix: string, key: Buffer, value: string): string | null {
  try {
    const raw = Buffer.from(value.slice(prefix.length), "base64");
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ct = raw.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    return null; // wrong key / corrupt data
  }
}

export function encryptSecret(plaintext: string): string {
  return encryptWith(V2_PREFIX, v2Key, plaintext);
}

/**
 * Decrypt a value produced by {@link encryptSecret}. Values without a known
 * prefix are treated as legacy plaintext and returned as-is.
 */
export function decryptSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith(V2_PREFIX)) return decryptWith(V2_PREFIX, v2Key, value);
  if (value.startsWith(V1_PREFIX)) return decryptWith(V1_PREFIX, v1Key, value);
  return value; // legacy plaintext
}
