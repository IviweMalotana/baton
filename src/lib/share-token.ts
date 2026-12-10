import { createHash, randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret } from "./crypto";
import { db } from "./db";

/**
 * Stakeholder share tokens.
 *
 * The database stores a SHA-256 hash for lookup and an AES-GCM ciphertext for
 * display, never the raw token. A stolen database dump alone therefore yields
 * no usable link, while the workspace can still re-open its own link.
 *
 * Legacy rows still carry a plaintext `token`; they are upgraded lazily the
 * first time the link is used.
 */

export const SHARE_TOKEN_BYTES = 24;

export function generateShareToken(): string {
  return randomBytes(SHARE_TOKEN_BYTES).toString("base64url");
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function shareTokenPrefix(token: string): string {
  return token.slice(0, 8);
}

export interface ShareLinkTokenFields {
  id?: string;
  token?: string | null;
  tokenHash?: string | null;
  tokenCipher?: string | null;
}

/** The raw token for display, from ciphertext or a legacy plaintext row. */
export function revealShareToken(row: ShareLinkTokenFields): string | null {
  if (row.tokenCipher) {
    const decrypted = decryptSecret(row.tokenCipher);
    if (decrypted) return decrypted;
  }
  return row.token ?? null;
}

/** Values to persist for a freshly generated token. */
export function shareTokenColumns(raw: string): {
  token: null;
  tokenHash: string;
  tokenCipher: string;
  tokenPrefix: string;
} {
  return {
    token: null,
    tokenHash: hashShareToken(raw),
    tokenCipher: encryptSecret(raw),
    tokenPrefix: shareTokenPrefix(raw),
  };
}

/**
 * Resolve a presented token to a link id, upgrading a legacy plaintext row on
 * first use. Returns null when the token matches nothing, has expired or was
 * revoked — enforcement lives here, so every read path inherits it.
 */
export async function resolveShareLinkId(raw: string | null | undefined): Promise<string | null> {
  if (!raw) return null;
  const hash = hashShareToken(raw);
  const now = Date.now();
  const usable = (row: { expiresAt: Date; revokedAt: Date | null } | null) =>
    Boolean(row && !row.revokedAt && row.expiresAt.getTime() > now);

  const byHash = await db.stakeholderLink.findUnique({
    where: { tokenHash: hash },
    select: { id: true, expiresAt: true, revokedAt: true },
  });
  if (byHash) return usable(byHash) ? byHash.id : null;

  const legacy = await db.stakeholderLink.findFirst({
    where: { token: raw },
    select: { id: true, expiresAt: true, revokedAt: true },
  });
  if (!legacy || !usable(legacy)) return null;

  await db.stakeholderLink
    .update({
      where: { id: legacy.id },
      data: {
        tokenHash: hash,
        tokenCipher: encryptSecret(raw),
        tokenPrefix: shareTokenPrefix(raw),
        token: null,
      },
    })
    .catch(() => undefined);

  return legacy.id;
}

/** Full row for a presented token (used by the feedback action). */
export async function findShareLinkByToken(raw: string | null | undefined) {
  const id = await resolveShareLinkId(raw);
  if (!id) return null;
  return db.stakeholderLink.findUnique({ where: { id } });
}
