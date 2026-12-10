"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { enqueueDesignProposal } from "@/lib/queue";

/**
 * Re-run the design proposal for a request.
 *
 * This is not a design editor: it only re-derives the proposal from the request
 * and the current code truth. It exists for requests that were created before a
 * baseline ran (so no proposal could be generated), and for re-running after a
 * new design version. The request text is still the only design input.
 */
export async function createDesignProposal(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) return;

  const requestId = String(formData.get("requestId") ?? "").trim();
  if (!requestId) return;

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true },
  });
  if (!request) return;

  const existing = await db.designProposal.findFirst({
    where: { requestId, status: { not: "rejected" } },
    select: { id: true },
  });
  await enqueueDesignProposal(requestId, Boolean(existing));

  revalidatePath(`/requests/${requestId}`);
}

/**
 * Approve or reject a design proposal. Approval makes it the reviewed proposed
 * truth; it becomes "released" only when the code contains its screens.
 */
export async function decideDesignProposal(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) return;

  const id = String(formData.get("proposalId") ?? "").trim();
  const decision = String(formData.get("decision") ?? "").trim();
  if (!id || (decision !== "approve" && decision !== "reject")) return;

  const proposal = await db.designProposal.findFirst({
    where: { id, companyId: user.companyId },
    select: { id: true, requestId: true, status: true },
  });
  if (!proposal || proposal.status === "released") return;

  const status = decision === "approve" ? "approved" : "rejected";
  await db.designProposal.update({ where: { id: proposal.id }, data: { status } });
  await db.pipelineEvent.create({
    data: {
      requestId: proposal.requestId,
      stage: "design",
      level: "info",
      message:
        decision === "approve"
          ? "Design proposal approved; it becomes the proposed truth for this request."
          : "Design proposal rejected.",
      data: JSON.stringify({ event: "design.decision", proposalId: proposal.id, status }),
    },
  });

  revalidatePath(`/requests/${proposal.requestId}`);
}
