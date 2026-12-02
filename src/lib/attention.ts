import type { Prisma } from "@prisma/client";
import { db } from "./db";

/**
 * The attention inbox: every request in the workspace that is blocked on a
 * person. This module owns both the query filter and the ordering/reason logic
 * so the nav count and the inbox page always agree.
 */

/** Statuses that always need a human. */
export const ATTENTION_STATUSES = [
  "AWAITING_APPROVAL",
  "AWAITING_ACCEPTANCE",
  "QUESTIONS",
  "FAILED",
] as const;

export type AttentionKind =
  | "failed"
  | "changes_requested"
  | "approval"
  | "acceptance"
  | "questions"
  | "discovery";

/**
 * Lower is more urgent. Failed work and requested changes come first, then the
 * approval/questions gates, then a ready discovery brief.
 */
export const ATTENTION_PRIORITY: Record<AttentionKind, number> = {
  failed: 0,
  changes_requested: 1,
  approval: 2,
  questions: 3,
  acceptance: 4,
  discovery: 5,
};

/** The minimum shape needed to decide why a request needs attention. */
export interface AttentionSignal {
  status: string;
  discoveryState: string;
  stakeholderFeedback: { decision: string }[];
}

export interface AttentionFeedback {
  decision: string;
  comment: string;
  name: string | null;
  email: string | null;
  createdAt: Date;
}

const attentionSelect = {
  id: true,
  title: true,
  status: true,
  discoveryState: true,
  createdAt: true,
  createdBy: { select: { name: true, email: true } },
  stakeholderFeedback: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: {
      decision: true,
      comment: true,
      name: true,
      email: true,
      createdAt: true,
    },
  },
} satisfies Prisma.RequestSelect;

export type AttentionRequest = Prisma.RequestGetPayload<{
  select: typeof attentionSelect;
}>;

/**
 * Company-scoped filter for requests that may need a human. The latest
 * stakeholder feedback is resolved in `listAttention`, which also drops rows
 * whose old CHANGES_REQUESTED feedback has since been superseded.
 */
export function attentionWhere(companyId: string): Prisma.RequestWhereInput {
  return {
    companyId,
    OR: [
      { status: { in: [...ATTENTION_STATUSES] } },
      { status: "DISCOVERY", discoveryState: "ready" },
      { stakeholderFeedback: { some: { decision: "CHANGES_REQUESTED" } } },
    ],
  };
}

/** Why this request is in the inbox, or null when nothing needs a person. */
export function attentionKind(signal: AttentionSignal): AttentionKind | null {
  if (signal.status === "FAILED") return "failed";
  if (signal.stakeholderFeedback.some((f) => f.decision === "CHANGES_REQUESTED")) {
    return "changes_requested";
  }
  if (signal.status === "AWAITING_APPROVAL") return "approval";
  if (signal.status === "QUESTIONS") return "questions";
  if (signal.status === "AWAITING_ACCEPTANCE") return "acceptance";
  if (signal.status === "DISCOVERY" && signal.discoveryState === "ready") {
    return "discovery";
  }
  return null;
}

/** One short line explaining what the person is being asked to do. */
export function attentionReason(signal: AttentionSignal): string {
  switch (attentionKind(signal)) {
    case "failed":
      return "A stage failed — open it to see why and retry.";
    case "changes_requested":
      return "A stakeholder requested changes.";
    case "approval":
      return "The brief is waiting for approval.";
    case "questions":
      return "Open questions need an answer.";
    case "acceptance":
      return "The requirements are waiting for acceptance.";
    case "discovery":
      return "The discovery brief is ready to confirm.";
    default:
      return "";
  }
}

/** Most urgent first, then oldest within the same urgency. */
export function sortAttention<T extends AttentionSignal & { createdAt: Date }>(
  rows: T[]
): T[] {
  const priority = (row: T): number => {
    const kind = attentionKind(row);
    return kind ? ATTENTION_PRIORITY[kind] : Number.MAX_SAFE_INTEGER;
  };
  return [...rows].sort(
    (a, b) =>
      priority(a) - priority(b) || a.createdAt.getTime() - b.createdAt.getTime()
  );
}

/** Company-scoped inbox rows, already filtered and ordered for display. */
export async function listAttention(companyId: string): Promise<AttentionRequest[]> {
  const rows = await db.request.findMany({
    where: attentionWhere(companyId),
    select: attentionSelect,
  });
  return sortAttention(rows.filter((row) => attentionKind(row) !== null));
}

/** Count used by the nav badge; computed from the same rows as the page. */
export async function countAttention(companyId: string): Promise<number> {
  return (await listAttention(companyId)).length;
}
