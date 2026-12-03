"use server";

import { generateShareToken, shareTokenColumns, findShareLinkByToken } from "@/lib/share-token";
import { auditEvent } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";

/**
 * Stakeholder magic links.
 *
 * A link is scoped to one request and one company. It lets a stakeholder read
 * the confirmed brief/BRD and leave a decision without an account. Tokens are
 * random, expire after 14 days, and can be revoked at any time. Creation and
 * revocation are delivery-pipeline actions; feedback is intentionally open to
 * anyone holding a valid token.
 */

const LINK_TTL_DAYS = 14;
const DECISIONS = ["COMMENT", "APPROVED", "CHANGES_REQUESTED"] as const;
type StakeholderDecision = (typeof DECISIONS)[number];

function asString(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeDecision(value: string): StakeholderDecision {
  const upper = value.toUpperCase();
  return (DECISIONS as readonly string[]).includes(upper)
    ? (upper as StakeholderDecision)
    : "COMMENT";
}

function sharePath(token: string, query?: Record<string, string>): string {
  const base = `/share/${encodeURIComponent(token)}`;
  if (!query) return base;
  const qs = new URLSearchParams(query).toString();
  return qs ? `${base}?${qs}` : base;
}

/** Log without ever failing the action if the audit write hiccups. */
async function logStakeholder(
  requestId: string,
  message: string,
  data?: unknown
): Promise<void> {
  await db.pipelineEvent
    .create({
      data: {
        requestId,
        stage: "stakeholder",
        message,
        data: data === undefined ? null : JSON.stringify(data),
      },
    })
    .catch(() => null);
}

/**
 * Create (or reuse) an active stakeholder link for a request. Re-running the
 * action never rotates a valid link, so an already-shared URL keeps working.
 */
export async function createStakeholderLink(formData: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = asString(formData.get("requestId"));
  if (!requestId) redirect("/requests");

  if (!can.runPipeline(user.role)) {
    redirect(`/requests/${encodeURIComponent(requestId)}`);
  }

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true },
  });
  if (!request) redirect("/requests");

  const now = new Date();
  const existing = await db.stakeholderLink.findFirst({
    where: {
      requestId: request.id,
      companyId: user.companyId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  if (!existing) {
    const expiresAt = new Date(now.getTime() + LINK_TTL_DAYS * 24 * 60 * 60 * 1000);
    await db.stakeholderLink.create({
      data: {
        ...shareTokenColumns(generateShareToken()),
        companyId: user.companyId,
        requestId: request.id,
        expiresAt,
      },
    });
    await logStakeholder(
      request.id,
      `Stakeholder link created by ${user.name ?? user.email}.`,
      { expiresAt: expiresAt.toISOString() }
    );
    await auditEvent({
      companyId: user.companyId,
      actorId: user.id,
      actorEmail: user.email,
      action: "share.created",
      target: request.id,
      metadata: { expiresAt: expiresAt.toISOString() },
    });
  }

  revalidatePath(`/requests/${request.id}`);
  redirect(`/requests/${request.id}`);
}

/** Revoke a specific link, or every live link on the request. */
export async function revokeStakeholderLink(formData: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = asString(formData.get("requestId"));
  if (!requestId) redirect("/requests");

  if (!can.runPipeline(user.role)) {
    redirect(`/requests/${encodeURIComponent(requestId)}`);
  }

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true },
  });
  if (!request) redirect("/requests");

  const linkId = asString(formData.get("linkId"));
  const revokedAt = new Date();

  if (linkId) {
    const link = await db.stakeholderLink.findFirst({
      where: {
        id: linkId,
        requestId: request.id,
        companyId: user.companyId,
        revokedAt: null,
      },
      select: { id: true },
    });
    if (link) {
      await db.stakeholderLink.update({
        where: { id: link.id },
        data: { revokedAt },
      });
    }
  } else {
    await db.stakeholderLink.updateMany({
      where: {
        requestId: request.id,
        companyId: user.companyId,
        revokedAt: null,
      },
      data: { revokedAt },
    });
  }

  await logStakeholder(
    request.id,
    `Stakeholder link revoked by ${user.name ?? user.email}.`
  );
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "share.revoked",
    target: request.id,
    metadata: linkId ? { linkId } : { all: true },
  });

  revalidatePath(`/requests/${request.id}`);
  redirect(`/requests/${request.id}`);
}

/**
 * Public feedback submission. No session: the token is the credential. The
 * action re-checks revocation/expiry because the form may be open while a link
 * is revoked.
 */
export async function submitStakeholderFeedback(formData: FormData): Promise<void> {
  const token = asString(formData.get("token"));
  if (!token) redirect("/");

  const link = await findShareLinkByToken(token);

  const now = new Date();
  if (!link || link.revokedAt || link.expiresAt.getTime() <= now.getTime()) {
    redirect(sharePath(token));
  }

  const comment = asString(formData.get("comment"));
  if (comment.length < 3) {
    redirect(
      sharePath(token, { error: "Add a short comment before submitting." })
    );
  }

  const name = asString(formData.get("name")).slice(0, 120) || null;
  const email = asString(formData.get("email")).slice(0, 200) || null;
  const decision = normalizeDecision(asString(formData.get("decision")));

  await db.stakeholderFeedback.create({
    data: {
      requestId: link.requestId,
      linkId: link.id,
      name,
      email,
      decision,
      comment: comment.slice(0, 4000),
    },
  });

  await logStakeholder(
    link.requestId,
    `Stakeholder feedback received (${decision}).`,
    { decision, hasEmail: Boolean(email) }
  );

  revalidatePath(sharePath(token));
  revalidatePath(`/requests/${link.requestId}`);
  redirect(sharePath(token, { submitted: "1" }));
}
