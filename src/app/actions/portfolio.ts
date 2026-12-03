"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { can } from "@/lib/auth";
import { requireUser } from "@/lib/guards";
import { runPortfolioTriage } from "@/lib/agents/portfolio";

/**
 * Cross-request product-owner triage.
 *
 * Ranks every open, unaccepted request against the others. The result is a
 * recommendation: each decision is stored unvalidated and the BA still accepts
 * it on the request page before anything is built.
 */
export async function runPortfolioTriageAction(): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) {
    redirect("/delivery?triage=denied");
  }

  const result = await runPortfolioTriage(user.companyId);
  revalidatePath("/delivery");

  if (result.error) {
    redirect("/delivery?triage=fallback");
  }
  redirect("/delivery?triage=ranked");
}
