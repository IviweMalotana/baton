"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { auditEvent } from "@/lib/audit";
import { deletionScheduleFrom } from "@/lib/company-deletion";

/**
 * Workspace erasure (GDPR Art. 17 / POPIA deletion).
 *
 * Only the owner can request or cancel. The request freezes the workspace and
 * schedules a hard delete after the grace period; the worker purges it even if
 * nobody opens the app again.
 */

export async function requestCompanyDeletion(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role !== "OWNER") redirect("/settings?danger=owner-only");

  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: { slug: true, name: true, deletionScheduledFor: true },
  });
  if (!company) redirect("/settings");

  if (company.deletionScheduledFor) redirect("/settings?danger=already-scheduled");

  const confirm = String(formData.get("confirm") ?? "").trim().toLowerCase();
  if (confirm !== company.slug.toLowerCase()) {
    redirect("/settings?danger=confirm");
  }

  const now = new Date();
  const scheduledFor = deletionScheduleFrom(now);

  await db.company.update({
    where: { id: user.companyId },
    data: {
      deletionRequestedAt: now,
      deletionScheduledFor: scheduledFor,
      deletionRequestedById: user.id,
    },
  });
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "deletion.requested",
    target: company.slug,
    metadata: { scheduledFor, graceDays: 7 },
  });

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  redirect("/settings?danger=scheduled");
}

export async function cancelCompanyDeletion(): Promise<void> {
  const user = await requireUser();
  if (user.role !== "OWNER") redirect("/settings?danger=owner-only");

  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: { slug: true, deletionScheduledFor: true },
  });
  if (!company?.deletionScheduledFor) redirect("/settings?danger=not-scheduled");

  await db.company.update({
    where: { id: user.companyId },
    data: {
      deletionRequestedAt: null,
      deletionScheduledFor: null,
      deletionRequestedById: null,
    },
  });
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "deletion.cancelled",
    target: company.slug,
    metadata: { wasScheduledFor: company.deletionScheduledFor },
  });

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  redirect("/settings?danger=cancelled");
}
