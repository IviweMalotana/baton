"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { logEvent } from "@/lib/agents/orchestrator";
import { enqueue } from "@/lib/queue";
import { deletionBlockMessage } from "@/lib/company-deletion";
import {
  PRODUCT_DECISIONS,
  TEAM_TASK_SPECS,
  blockingDependencies,
  roleLabel,
  teamGateStatus,
  type ProductDecisionValue,
} from "@/lib/agents/deliveryTeam";

/**
 * BA actions for the delivery team.
 *
 * The BA is the delivery lead: agents draft, the BA validates (or requests
 * changes), and only `startDeliveryBuild` releases the sprint into the builder.
 * Every query is company-scoped through the request, and every mutation is
 * logged to the request's pipeline audit trail.
 */

function backToRequest(requestId: string): string {
  return `/requests/${requestId}`;
}

async function loadRequest(requestId: string, companyId: string) {
  if (!requestId) return null;
  return db.request.findFirst({
    where: { id: requestId, companyId },
    select: { id: true, status: true },
  });
}

async function loadTask(taskId: string, companyId: string) {
  if (!taskId) return null;
  return db.deliveryTask.findFirst({
    where: { id: taskId, request: { companyId } },
    include: { request: { select: { status: true } } },
  });
}

async function loadDecision(requestId: string, companyId: string) {
  return db.productDecision.findFirst({
    where: { requestId, request: { companyId } },
  });
}

/** Mark one specialist handoff validated by the BA. */
export async function validateDeliveryTask(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const taskId = String(formData.get("taskId") ?? "");
  const note = (formData.get("note") as string | null)?.trim() || null;
  const task = await loadTask(taskId, user.companyId);
  if (!task) redirect("/requests");

  // A task cannot be approved before the work it depends on. This is the BA
  // controlling movement through the sprint, not just a UI hint.
  const siblings = await db.deliveryTask.findMany({
    where: { requestId: task.requestId },
    select: { key: true, title: true, status: true },
  });
  const blockers = blockingDependencies(task, siblings);
  if (blockers.length > 0) {
    await logEvent(
      task.requestId,
      "team",
      `Cannot validate "${task.title}" yet — waiting on ${blockers
        .map((blocker) => blocker.title)
        .join(", ")}.`,
      { key: task.key, blockedBy: blockers.map((blocker) => blocker.key) },
      "warn"
    );
    revalidatePath(backToRequest(task.requestId));
    redirect(backToRequest(task.requestId));
  }

  await db.deliveryTask.update({
    where: { id: task.id },
    data: {
      status: "validated",
      validatedById: user.id,
      validatedAt: new Date(),
      validationNote: note,
    },
  });
  await logEvent(
    task.requestId,
    "team",
    `${user.name ?? user.email} validated "${task.title}" (${roleLabel(task.role)}).`,
    note ? { key: task.key, role: task.role, note } : { key: task.key, role: task.role }
  );

  revalidatePath(backToRequest(task.requestId));
  redirect(backToRequest(task.requestId));
}

/**
 * Re-draft every handoff whose agent fell back (no provider, a timeout or an
 * empty answer). This is the recovery path after a partial team run: only the
 * failed tasks are re-queued, and validated work is untouched.
 */
export async function redraftFailedDeliveryTasks(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const request = await loadRequest(requestId, user.companyId);
  if (!request) redirect("/requests");

  const failed = await db.deliveryTask.findMany({
    where: {
      requestId,
      model: "fallback",
      status: { not: "validated" },
    },
    select: { id: true, key: true },
  });

  if (failed.length === 0) {
    await logEvent(
      requestId,
      "team",
      "No fallback handoffs needed re-drafting.",
      undefined,
      "warn"
    );
    revalidatePath(backToRequest(requestId));
    redirect(backToRequest(requestId));
  }

  await db.deliveryTask.updateMany({
    where: { id: { in: failed.map((task) => task.id) } },
    data: {
      status: "changes",
      validationNote: "Re-draft requested after an agent failure.",
      validatedById: null,
      validatedAt: null,
    },
  });
  await logEvent(
    requestId,
    "team",
    `${user.name ?? user.email} queued a re-draft of ${failed.length} failed handoff(s).`,
    { keys: failed.map((task) => task.key) }
  );

  if (
    request.status === "TEAM_PLANNING" ||
    request.status === "AWAITING_TEAM_VALIDATION"
  ) {
    await enqueue("after_approval", requestId);
  }

  revalidatePath(backToRequest(requestId));
  redirect(backToRequest(requestId));
}

/** Send one handoff back to its specialist with a required reason. */
export async function requestDeliveryTaskChanges(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const taskId = String(formData.get("taskId") ?? "");
  const note = (formData.get("note") as string | null)?.trim() ?? "";
  const task = await loadTask(taskId, user.companyId);
  if (!task) redirect("/requests");

  if (!note) {
    await logEvent(
      task.requestId,
      "team",
      `Changes were requested for the ${roleLabel(task.role)} handoff without a note — ignored.`,
      undefined,
      "warn"
    );
    revalidatePath(backToRequest(task.requestId));
    redirect(backToRequest(task.requestId));
  }

  await db.deliveryTask.update({
    where: { id: task.id },
    data: {
      status: "changes",
      validationNote: note,
      validatedById: null,
      validatedAt: null,
    },
  });
  await logEvent(
    task.requestId,
    "team",
    `${user.name ?? user.email} requested changes to "${task.title}" (${roleLabel(task.role)}).`,
    { key: task.key, role: task.role, note }
  );

  // The specialist re-drafts in the background through the normal pipeline.
  if (
    task.request.status === "TEAM_PLANNING" ||
    task.request.status === "AWAITING_TEAM_VALIDATION"
  ) {
    await enqueue("after_approval", task.requestId);
    await logEvent(task.requestId, "team", "Re-draft queued for the changed handoff.");
  }

  revalidatePath(backToRequest(task.requestId));
  redirect(backToRequest(task.requestId));
}

/**
 * Validate every handoff that is still a fresh draft, in dependency order. A
 * task whose dependency is still a draft waits for the next round, so this can
 * never validate a task ahead of the work it builds on.
 */
export async function validateAllDeliveryTasks(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const request = await loadRequest(requestId, user.companyId);
  if (!request) redirect("/requests");

  let validated = 0;
  let blocked = 0;

  for (let round = 0; round < TEAM_TASK_SPECS.length; round++) {
    const tasks = await db.deliveryTask.findMany({
      where: { requestId },
      select: { id: true, key: true, title: true, dependsOn: true, status: true },
    });
    const ready = tasks.filter(
      (task) =>
        task.status === "drafted" &&
        blockingDependencies(task, tasks).length === 0
    );
    if (ready.length === 0) {
      blocked = tasks.filter((task) => task.status === "drafted").length;
      break;
    }

    const result = await db.deliveryTask.updateMany({
      where: { id: { in: ready.map((task) => task.id) } },
      data: {
        status: "validated",
        validatedById: user.id,
        validatedAt: new Date(),
      },
    });
    validated += result.count;
  }

  await logEvent(
    requestId,
    "team",
    validated > 0
      ? `${user.name ?? user.email} validated ${validated} handoff(s) in dependency order.` +
          (blocked > 0 ? ` ${blocked} still waiting on earlier work.` : "")
      : `${user.name ?? user.email} found no drafted handoffs ready to validate.`,
    { validated, blocked },
    validated > 0 ? "info" : "warn"
  );

  revalidatePath(backToRequest(requestId));
  redirect(backToRequest(requestId));
}

/** Accept the product owner's triage decision as-is. */
export async function acceptProductDecision(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const request = await loadRequest(requestId, user.companyId);
  if (!request) redirect("/requests");

  const decision = await loadDecision(requestId, user.companyId);
  if (!decision) {
    await logEvent(
      requestId,
      "team",
      "No product owner decision exists yet — nothing to accept.",
      undefined,
      "warn"
    );
    revalidatePath(backToRequest(requestId));
    redirect(backToRequest(requestId));
  }

  await db.productDecision.update({
    where: { requestId },
    data: { validatedById: user.id, validatedAt: new Date() },
  });
  await logEvent(
    requestId,
    "team",
    `${user.name ?? user.email} accepted the product owner decision: ${decision.decision}.`,
    { decision: decision.decision, model: decision.model }
  );

  revalidatePath(backToRequest(requestId));
  redirect(backToRequest(requestId));
}

/**
 * BA override of the product owner: set NOW/NEXT/LATER/NO and mark it
 * validated. Lets a human own the call without editing the agent output.
 */
export async function overrideProductDecision(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const raw = String(formData.get("decision") ?? "").trim().toUpperCase();
  const note = (formData.get("note") as string | null)?.trim() || null;
  const request = await loadRequest(requestId, user.companyId);
  if (!request) redirect("/requests");

  const decision = PRODUCT_DECISIONS.find((d) => d === raw) as
    | ProductDecisionValue
    | undefined;
  if (!decision) {
    await logEvent(
      requestId,
      "team",
      `Product decision override ignored — "${raw}" is not NOW, NEXT, LATER or NO.`,
      undefined,
      "warn"
    );
    revalidatePath(backToRequest(requestId));
    redirect(backToRequest(requestId));
  }

  const existing = await loadDecision(requestId, user.companyId);
  const data = {
    decision,
    rationale:
      note ??
      existing?.rationale ??
      `Overridden by ${user.name ?? user.email} during team review.`,
    validatedById: user.id,
    validatedAt: new Date(),
  };

  await db.productDecision.upsert({
    where: { requestId },
    create: {
      requestId,
      ...data,
      model: existing?.model ?? "manual",
    },
    update: data,
  });
  await logEvent(
    requestId,
    "team",
    `${user.name ?? user.email} overrode the product owner decision to ${decision}.`,
    note ? { decision, note } : { decision }
  );

  revalidatePath(backToRequest(requestId));
  redirect(backToRequest(requestId));
}

/**
 * Release the sprint into the builder. Requires every specialist task validated
 * and a validated NOW product decision — the same gate the orchestrator
 * enforces, so a stale page cannot start a partial team's build.
 */
export async function startDeliveryBuild(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");
  if (await deletionBlockMessage(user.companyId)) redirect("/settings");

  const requestId = String(formData.get("requestId") ?? "");
  const request = await loadRequest(requestId, user.companyId);
  if (!request) redirect("/requests");

  const [tasks, decision] = await Promise.all([
    db.deliveryTask.findMany({ where: { requestId } }),
    loadDecision(requestId, user.companyId),
  ]);
  const gate = teamGateStatus(tasks, decision);
  if (!gate.ready) {
    await logEvent(
      requestId,
      "team",
      `Build not started: ${gate.reason}`,
      { missingKeys: gate.missingKeys, unvalidatedKeys: gate.unvalidatedKeys },
      "warn"
    );
    revalidatePath(backToRequest(requestId));
    redirect(backToRequest(requestId));
  }

  await db.request.update({
    where: { id: requestId },
    data: {
      teamValidatedAt: new Date(),
      // Only move a parked request forward; never clobber a later stage.
      ...(request.status === "AWAITING_TEAM_VALIDATION"
        ? { status: "TEAM_PLANNING" }
        : {}),
    },
  });
  await logEvent(
    requestId,
    "team",
    `${user.name ?? user.email} validated all ${tasks.length} handoffs and marked the spec ready for development.`,
    { tasks: tasks.map((task) => task.key || task.role), decision: decision?.decision }
  );

  await enqueue("after_approval", requestId);
  revalidatePath(backToRequest(requestId));
  redirect(backToRequest(requestId));
}
