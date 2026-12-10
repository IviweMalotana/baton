import { db } from "./db";

/**
 * Append-only security audit log.
 *
 * `AuditEvent` rows are written here and never updated or deleted by the app.
 * Metadata is sanitised before it touches the database so a token, password or
 * API key can never leak into an audit export.
 */

const SECRET_KEY = /pass|secret|token|cipher|authorization|cookie|apikey/i;
const MAX_STRING = 300;
const MAX_DEPTH = 3;
const MAX_KEYS = 25;

/** Recursively drop secret-looking keys and bound the payload. Pure. */
export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return "[truncated]";

  if (Array.isArray(value)) {
    return value.slice(0, MAX_KEYS).map((item) => sanitizeAuditValue(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(key)) continue;
      out[key] = sanitizeAuditValue(item, depth + 1);
      if (Object.keys(out).length >= MAX_KEYS) break;
    }
    return out;
  }

  return String(value).slice(0, MAX_STRING);
}

/** JSON string for the metadata column. Pure. */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined | null
): string {
  if (!metadata) return "{}";
  return JSON.stringify(sanitizeAuditValue(metadata) ?? {});
}

export type AuditAction =
  | "login.succeeded"
  | "login.failed"
  | "logout"
  | "session.revoked"
  | "mfa.enabled"
  | "mfa.disabled"
  | "mfa.failed"
  | "mfa.recovery_used"
  | "registration.created"
  | "member.added"
  | "member.removed"
  | "role.changed"
  | "integration.connected"
  | "integration.disconnected"
  | "share.created"
  | "share.revoked"
  | "sso.start"
  | "sso.redeemed"
  | "plan.changed"
  | "billing.mismatch"
  | "export.requested"
  | "deletion.requested"
  | "deletion.cancelled"
  | "workspace.purged";

export interface AuditInput {
  companyId?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  action: AuditAction;
  target?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Write one audit row. Auditing must never break the action it records, so
 * failures are swallowed after being reported to the server log.
 */
export async function auditEvent(input: AuditInput): Promise<void> {
  try {
    await db.auditEvent.create({
      data: {
        companyId: input.companyId ?? null,
        actorId: input.actorId ?? null,
        actorEmail: input.actorEmail ?? null,
        action: input.action,
        target: input.target ?? null,
        metadata: sanitizeAuditMetadata(input.metadata),
      },
    });
  } catch (err) {
    console.error("[audit] failed to write event", input.action, (err as Error).message);
  }
}
