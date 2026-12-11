"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { env } from "@/lib/env";
import {
  addIssueComment,
  getIssue,
  openConnection,
  type JiraIssueSummary,
} from "@/lib/jira/client";

/**
 * Request-level Jira actions: link / update / unlink the Jira issue that a
 * MyLittleBA request drives, re-read it into the local index, and post status
 * comments back. Every lookup is company-scoped (`id AND companyId`), and the
 * caller must be able to run the pipeline.
 */

/** Jira keys look like "ENG-123"; project keys are uppercase alphanumeric. */
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

function asString(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function errorMessage(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 300);
}

/** Build the request-detail URL carrying a human-readable result banner. */
function backTo(requestId: string, params: Record<string, string>): string {
  const qs = new URLSearchParams(params);
  return `/requests/${encodeURIComponent(requestId)}?${qs.toString()}`;
}

function fail(requestId: string, message: string): string {
  return backTo(requestId, { jira: "error", jiraMessage: message });
}

/** Append a Jira note to the request's activity log without ever failing the action. */
async function logJira(requestId: string, message: string, data?: unknown): Promise<void> {
  await db.pipelineEvent
    .create({
      data: {
        requestId,
        stage: "jira",
        message,
        data: data === undefined ? null : JSON.stringify(data),
      },
    })
    .catch(() => null);
}

/**
 * Upsert the JiraIssue mirror row under the company's connection. `raw` keeps
 * the full issue payload so later stages can re-read fields we don't map yet.
 */
async function upsertIssue(
  connectionId: string,
  detail: { raw: unknown; summary: JiraIssueSummary }
): Promise<void> {
  const summary = detail.summary;
  const dash = summary.key.lastIndexOf("-");
  const projectKey = dash > 0 ? summary.key.slice(0, dash) : summary.key;
  const data = {
    projectKey,
    issueKey: summary.key,
    issueType: summary.issueType,
    summary: summary.summary,
    status: summary.status,
    assignee: summary.assignee,
    priority: summary.priority,
    sprint: summary.sprint,
    parentKey: summary.parentKey,
    raw: JSON.stringify(detail.raw ?? {}),
  };
  await db.jiraIssue.upsert({
    where: {
      connectionId_issueKey: { connectionId, issueKey: summary.key },
    },
    create: { connectionId, ...data },
    update: data,
  });
}

/** Link (or re-link) a request to a Jira issue, verifying it against Jira first. */
export async function linkJiraIssue(formData: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = asString(formData.get("requestId"));
  if (!requestId) redirect("/requests");

  if (!can.runPipeline(user.role)) {
    redirect(fail(requestId, "You do not have permission to link Jira issues."));
  }

  const key = asString(formData.get("issueKey")).toUpperCase();
  if (!ISSUE_KEY_RE.test(key)) {
    redirect(fail(requestId, "Enter a Jira issue key such as ENG-123."));
  }

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true },
  });
  if (!request) redirect("/requests");

  const connection = await db.jiraConnection.findUnique({
    where: { companyId: user.companyId },
  });
  if (!connection) {
    redirect(fail(request.id, "Connect Jira in Integrations before linking an issue."));
  }

  let detail: { raw: unknown; summary: JiraIssueSummary } | null = null;
  try {
    detail = await getIssue(openConnection(connection), key);
  } catch (err) {
    redirect(fail(request.id, `Could not read ${key} from Jira: ${errorMessage(err)}`));
  }
  if (!detail) redirect(fail(request.id, `Jira did not return ${key}.`));

  await upsertIssue(connection.id, detail);
  await db.request.update({
    where: { id: request.id },
    data: { jiraIssueKey: detail.summary.key },
  });
  await logJira(request.id, `Linked Jira issue ${detail.summary.key}.`, {
    key: detail.summary.key,
    status: detail.summary.status,
  });

  revalidatePath(`/requests/${request.id}`);
  redirect(
    backTo(request.id, {
      jira: "linked",
      jiraMessage: `${detail.summary.key} is linked and synced (${detail.summary.status}).`,
    })
  );
}

/** Re-read the currently linked issue into the local JiraIssue mirror. */
export async function syncJiraIssue(formData: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = asString(formData.get("requestId"));
  if (!requestId) redirect("/requests");

  if (!can.runPipeline(user.role)) {
    redirect(fail(requestId, "You do not have permission to sync Jira issues."));
  }

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true, jiraIssueKey: true },
  });
  if (!request) redirect("/requests");
  const issueKey = request.jiraIssueKey;
  if (!issueKey) {
    redirect(fail(request.id, "Link a Jira issue before syncing."));
  }

  const connection = await db.jiraConnection.findUnique({
    where: { companyId: user.companyId },
  });
  if (!connection) {
    redirect(fail(request.id, "Connect Jira in Integrations before syncing an issue."));
  }

  let detail: { raw: unknown; summary: JiraIssueSummary } | null = null;
  try {
    detail = await getIssue(openConnection(connection), issueKey);
  } catch (err) {
    redirect(
      fail(request.id, `Could not refresh ${issueKey} from Jira: ${errorMessage(err)}`)
    );
  }
  if (!detail) redirect(fail(request.id, `Jira did not return ${issueKey}.`));

  await upsertIssue(connection.id, detail);
  await logJira(request.id, `Synced Jira issue ${detail.summary.key}.`, {
    status: detail.summary.status,
  });

  revalidatePath(`/requests/${request.id}`);
  redirect(
    backTo(request.id, {
      jira: "synced",
      jiraMessage: `${detail.summary.key} synced (${detail.summary.status}).`,
    })
  );
}

/** Remove the link from the request. The mirrored JiraIssue row is kept. */
export async function unlinkJiraIssue(formData: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = asString(formData.get("requestId"));
  if (!requestId) redirect("/requests");

  if (!can.runPipeline(user.role)) {
    redirect(fail(requestId, "You do not have permission to unlink Jira issues."));
  }

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: { id: true, jiraIssueKey: true },
  });
  if (!request) redirect("/requests");

  const previous = request.jiraIssueKey;
  await db.request.update({
    where: { id: request.id },
    data: { jiraIssueKey: null },
  });
  await logJira(
    request.id,
    previous ? `Unlinked Jira issue ${previous}.` : "Cleared the empty Jira link.",
    previous ? { key: previous } : undefined
  );

  revalidatePath(`/requests/${request.id}`);
  redirect(
    backTo(request.id, {
      jira: "unlinked",
      jiraMessage: previous ? `${previous} unlinked.` : "Jira link cleared.",
    })
  );
}

/**
 * Post a short status comment (request status + PR link) to the linked Jira
 * issue. Best-effort: a Jira outage reports back on the page, never crashes it.
 */
export async function postJiraStatusComment(formData: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = asString(formData.get("requestId"));
  if (!requestId) redirect("/requests");

  if (!can.runPipeline(user.role)) {
    redirect(fail(requestId, "You do not have permission to comment on Jira issues."));
  }

  const request = await db.request.findFirst({
    where: { id: requestId, companyId: user.companyId },
    select: {
      id: true,
      title: true,
      status: true,
      jiraIssueKey: true,
      pullReq: { select: { url: true, title: true } },
    },
  });
  if (!request) redirect("/requests");
  const issueKey = request.jiraIssueKey;
  if (!issueKey) {
    redirect(fail(request.id, "Link a Jira issue before commenting."));
  }

  const connection = await db.jiraConnection.findUnique({
    where: { companyId: user.companyId },
  });
  if (!connection) {
    redirect(fail(request.id, "Connect Jira in Integrations before commenting."));
  }

  const lines = [
    `MyLittleBA status for "${request.title}"`,
    `Pipeline status: ${request.status}`,
    `Request: ${env.APP_URL.replace(/\/$/, "")}/requests/${request.id}`,
  ];
  if (request.pullReq?.url) {
    lines.push(`Pull request: ${request.pullReq.title ?? "PR"} — ${request.pullReq.url}`);
  }

  try {
    await addIssueComment(openConnection(connection), issueKey, lines.join("\n\n"));
  } catch (err) {
    redirect(
      fail(request.id, `Could not comment on ${issueKey}: ${errorMessage(err)}`)
    );
  }

  await logJira(request.id, `Posted a status comment to ${issueKey}.`, {
    status: request.status,
    prUrl: request.pullReq?.url ?? null,
  });

  revalidatePath(`/requests/${request.id}`);
  redirect(
    backTo(request.id, {
      jira: "commented",
      jiraMessage: `Posted a status comment to ${issueKey}.`,
    })
  );
}
