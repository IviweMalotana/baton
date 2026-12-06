"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { buildContext, logEvent } from "@/lib/agents/orchestrator";
import { runDiagramSuite, sanitizeDiagramSource } from "@/lib/agents/diagrams";
import { aiReady, pickModel, runAgentText } from "@/lib/ai/providers";
import { withAiUsage } from "@/lib/ai/usage";
import { features } from "@/lib/env";

/**
 * BA edits to generated diagrams.
 *
 * A diagram is source, not an image: the BA can change the old process flow in
 * place. Every save keeps the previous version, so nothing is silently lost and
 * an older process can be restored.
 */

export async function updateDiagram(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const diagramId = String(formData.get("diagramId") ?? "");
  const title = (formData.get("title") as string | null)?.trim() ?? "";
  const source = sanitizeDiagramSource(formData.get("source"));

  const diagram = await db.diagram.findFirst({
    where: { id: diagramId, request: { companyId: user.companyId } },
    select: { id: true, requestId: true, title: true, source: true, version: true },
  });
  if (!diagram) redirect("/requests");

  if (!source) {
    redirect(`/requests/${diagram.requestId}?diagram=invalid`);
  }

  await db.diagramVersion.create({
    data: {
      diagramId: diagram.id,
      version: diagram.version,
      title: diagram.title,
      source: diagram.source,
      createdById: user.id,
    },
  });

  await db.diagram.update({
    where: { id: diagram.id },
    data: {
      title: title || diagram.title,
      source,
      version: { increment: 1 },
      editedById: user.id,
      editedAt: new Date(),
      model: "manual",
    },
  });

  await logEvent(
    diagram.requestId,
    "diagram",
    `${user.name ?? user.email} edited the diagram to v${diagram.version + 1}.`,
    { diagramId: diagram.id, version: diagram.version + 1 }
  );

  revalidatePath(`/requests/${diagram.requestId}`);
  redirect(`/requests/${diagram.requestId}?diagram=saved`);
}

/** Add any diagram kinds that are missing, without overwriting edited ones. */
export async function generateMissingDiagrams(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const requestId = String(formData.get("requestId") ?? "");
  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
  });
  if (!request) redirect("/requests");

  const brdRow = await db.brd.findUnique({ where: { requestId } });
  if (!brdRow) redirect(`/requests/${requestId}?diagram=no-brd`);

  const planRow = await db.plan.findUnique({ where: { requestId } });
  const brd = {
    narrative: brdRow.narrative,
    gherkin: brdRow.gherkin,
    acceptanceCriteria: JSON.parse(brdRow.acceptanceCriteria) as string[],
    devOpsNotes: JSON.parse(brdRow.devOpsNotes) as string[],
    model: brdRow.model,
  };
  const plan = planRow
    ? {
        summary: planRow.summary,
        steps: JSON.parse(planRow.steps) as string[],
        files: JSON.parse(planRow.files) as string[],
      }
    : { summary: request.description, steps: [], files: [] };

  const ctx = await buildContext(request);
  await withAiUsage(
    {
      companyId: user.companyId,
      requestId,
      actorId: user.id,
      kind: "diagram-suite",
      role: "ba",
    },
    () => runDiagramSuite(ctx, plan, brd, { onlyMissing: true })
  );
  await logEvent(requestId, "diagram", "Generated the missing diagram kinds.");
  revalidatePath(`/requests/${requestId}`);
  redirect(`/requests/${requestId}?diagram=generated`);
}

export async function restoreDiagramVersion(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const versionId = String(formData.get("versionId") ?? "");
  const version = await db.diagramVersion.findFirst({
    where: { id: versionId, diagram: { request: { companyId: user.companyId } } },
    include: {
      diagram: { select: { id: true, requestId: true, title: true, source: true, version: true } },
    },
  });
  if (!version) redirect("/requests");

  // Keep the current state before restoring.
  await db.diagramVersion.create({
    data: {
      diagramId: version.diagram.id,
      version: version.diagram.version,
      title: version.diagram.title,
      source: version.diagram.source,
      createdById: user.id,
    },
  });

  await db.diagram.update({
    where: { id: version.diagram.id },
    data: {
      title: version.title,
      source: version.source,
      version: { increment: 1 },
      editedById: user.id,
      editedAt: new Date(),
      model: "manual",
    },
  });

  await logEvent(
    version.diagram.requestId,
    "diagram",
    `${user.name ?? user.email} restored diagram v${version.version} as v${version.diagram.version + 1}.`,
    { diagramId: version.diagram.id, restoredVersion: version.version }
  );

  revalidatePath(`/requests/${version.diagram.requestId}`);
  redirect(`/requests/${version.diagram.requestId}?diagram=restored`);
}

/** Ask the model to change the diagram from the current version, then keep it. */
export async function promptEditDiagram(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const diagramId = String(formData.get("diagramId") ?? "");
  const instruction = String(formData.get("instruction") ?? "").trim();
  if (!instruction) redirect("/requests");

  const diagram = await db.diagram.findFirst({
    where: { id: diagramId, request: { companyId: user.companyId } },
    select: {
      id: true,
      requestId: true,
      kind: true,
      title: true,
      source: true,
      notes: true,
      version: true,
    },
  });
  if (!diagram) redirect("/requests");

  if (!features.ai || !aiReady()) {
    redirect(`/requests/${diagram.requestId}?diagram=no-ai`);
  }

  const model = pickModel("ba", null).model;
  let next: string | null = null;
  try {
    const text = await withAiUsage(
      {
        companyId: user.companyId,
        requestId: diagram.requestId,
        actorId: user.id,
        kind: "diagram-edit",
        role: "ba",
      },
      () =>
        runAgentText({
          role: "ba",
          routing: null,
          req: {
            system:
              "You edit Mermaid diagrams for a business analyst. Return the complete updated Mermaid source only — no fences, no commentary. Keep it valid, keep existing nodes unless asked to remove them.",
            user: [
              `Diagram: ${diagram.title} (${diagram.kind})`,
              `Current source:\n${diagram.source}`,
              "",
              `Change requested: ${instruction}`,
              "",
              "Return the full updated Mermaid source.",
            ].join("\n"),
            maxTokens: 2200,
          },
        })
    );
    next = sanitizeDiagramSource(text);
  } catch (err) {
    await logEvent(
      diagram.requestId,
      "diagram",
      `AI edit failed: ${(err as Error).message}`,
      undefined,
      "warn"
    );
  }

  if (!next) redirect(`/requests/${diagram.requestId}?diagram=invalid`);

  await db.diagramVersion.create({
    data: {
      diagramId: diagram.id,
      version: diagram.version,
      title: diagram.title,
      source: diagram.source,
      createdById: user.id,
    },
  });
  await db.diagram.update({
    where: { id: diagram.id },
    data: {
      source: next,
      version: { increment: 1 },
      editedById: user.id,
      editedAt: new Date(),
      model: `ai-edit · ${model}`,
    },
  });
  await logEvent(
    diagram.requestId,
    "diagram",
    `${user.name ?? user.email} asked for a diagram change: "${instruction.slice(0, 120)}" (v${diagram.version + 1}).`,
    { diagramId: diagram.id, version: diagram.version + 1 }
  );

  revalidatePath(`/requests/${diagram.requestId}`);
  redirect(`/requests/${diagram.requestId}?diagram=ai`);
}