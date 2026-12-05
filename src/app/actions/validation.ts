"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { enqueueValidation } from "@/lib/queue";
import { logEvent } from "@/lib/agents/orchestrator";
import { buildValidationScenario, validationVerdict } from "@/lib/agents/validation";

/**
 * Queue a Playwright validation run against a URL.
 *
 * The run is executed by the worker (not the request path) and stored as a
 * before/after record. Baton plans the steps with the model and drives the
 * browser with playwright-core; no repository code is executed.
 */
export async function runValidation(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runVerification(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const storyId = String(formData.get("storyId") ?? "") || null;
  const phase = String(formData.get("phase") ?? "after") === "before" ? "before" : "after";
  const rawUrl = String(formData.get("url") ?? "").trim();

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true, title: true },
  });
  if (!request) redirect("/requests");

  let url: URL;
  try {
    url = new URL(rawUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
  } catch {
    redirect(`/requests/${requestId}?validation=url`);
  }

  const [story, brd] = await Promise.all([
    storyId
      ? db.story.findFirst({ where: { id: storyId, requestId } })
      : Promise.resolve(null),
    db.brd.findUnique({ where: { requestId }, select: { acceptanceCriteria: true } }),
  ]);

  const acceptance = story
    ? (JSON.parse(story.acceptance || "[]") as string[])
    : brd
      ? (JSON.parse(brd.acceptanceCriteria || "[]") as string[])
      : [];
  const rules = story
    ? (JSON.parse(story.qaRules || "[]") as { given?: string; when?: string; then?: string }[])
    : [];

  const scenario = buildValidationScenario({
    title: story?.title ?? request.title,
    acceptance,
    rules,
  });

  const run = await db.validationRun.create({
    data: {
      companyId: user.companyId,
      requestId,
      storyId: story?.id ?? null,
      phase,
      url: url.toString(),
      scenario,
      status: "queued",
    },
  });

  await enqueueValidation(run.id, requestId);
  await logEvent(requestId, "validation", `${phase === "before" ? "Before" : "After"} validation queued for ${url.toString()}.`, {
    runId: run.id,
    phase,
  });

  revalidatePath(`/requests/${requestId}`);
  redirect(`/requests/${requestId}?validation=${run.id}`);
}

/** Seal a passing after-run (with its baseline) as the approved evidence. */
export async function sealValidationEvidence(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runVerification(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const afterRunId = String(formData.get("afterRunId") ?? "");
  const beforeRunId = String(formData.get("beforeRunId") ?? "") || null;
  const storyId = String(formData.get("storyId") ?? "") || null;
  const note = (formData.get("note") as string | null)?.trim() ?? "";

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true },
  });
  if (!request) redirect("/requests");

  const after = await db.validationRun.findFirst({
    where: { id: afterRunId, requestId },
    select: { id: true, status: true },
  });
  if (!after || after.status !== "passed") {
    await logEvent(requestId, "validation", "Evidence not sealed: the after-run has not passed.", undefined, "warn");
    revalidatePath(`/requests/${requestId}`);
    redirect(`/requests/${requestId}?evidence=not-passed`);
  }

  const before = beforeRunId
    ? await db.validationRun.findFirst({
        where: { id: beforeRunId, requestId },
        select: { id: true, status: true },
      })
    : null;
  const verdict = validationVerdict(before?.status, after.status).verdict;

  const evidence = await db.validationEvidence.create({
    data: {
      companyId: user.companyId,
      requestId,
      storyId,
      beforeRunId: before?.id ?? null,
      afterRunId: after.id,
      verdict,
      note,
      approvedById: user.id,
      approvedAt: new Date(),
    },
  });

  await logEvent(
    requestId,
    "validation",
    `${user.name ?? user.email} sealed validation evidence: ${verdict}.`,
    { evidenceId: evidence.id, verdict }
  );

  revalidatePath(`/requests/${requestId}`);
  redirect(`/requests/${requestId}?evidence=sealed`);
}