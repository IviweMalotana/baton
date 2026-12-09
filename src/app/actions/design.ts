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
