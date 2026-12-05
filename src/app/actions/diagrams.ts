"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { logEvent } from "@/lib/agents/orchestrator";
import { sanitizeDiagramSource } from "@/lib/agents/diagrams";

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
