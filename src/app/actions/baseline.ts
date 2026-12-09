"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { startBaseline } from "@/lib/baseline/runner";

/**
 * Start the full repository/project baseline from the connections or projects
 * screen. The worker runs the steps and writes progress; this action only
 * queues the run and sends the user back to the progress panel.
 */
export async function startBaselineAction(): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role) && !can.runPipeline(user.role)) {
    redirect("/connections?baseline=denied");
  }

  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: { githubConnected: true, githubDefaultRepo: true },
  });
  if (!company?.githubConnected || !company.githubDefaultRepo) {
    redirect("/connections?scan=not-connected");
  }

  const project = await db.project.findFirst({
    where: { companyId: user.companyId, repoFullName: company.githubDefaultRepo },
    select: { jiraProjectKey: true },
  });

  await startBaseline(user.companyId, {
    repo: company.githubDefaultRepo,
    jiraProjectKey: project?.jiraProjectKey ?? null,
  });

  revalidatePath("/connections");
  revalidatePath("/projects");
  redirect("/connections?scan=started");
}
