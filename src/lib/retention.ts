import { db } from "./db";

/**
 * Retention sweep.
 *
 * Enforces the published schedule: temporary operational records age out, while
 * workspace content is kept until the owner deletes the workspace. Runs from
 * the worker, so it does not depend on anyone visiting the app.
 */

export const RETENTION = {
  /** Agent runs and pipeline events: 12 months. */
  operationalDays: 365,
  /** Closed requests (DONE/FAILED) and everything cascading from them: 24 months. */
  closedRequestDays: 730,
  /** Expired stakeholder links: purge 30 days after expiry. */
  expiredLinkGraceDays: 30,
} as const;

export function retentionCutoff(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export interface RetentionResult {
  agentRuns: number;
  pipelineEvents: number;
  closedRequests: number;
  expiredLinks: number;
}

export async function runRetentionSweep(now: Date = new Date()): Promise<RetentionResult> {
  const operationalCutoff = retentionCutoff(now, RETENTION.operationalDays);
  const requestCutoff = retentionCutoff(now, RETENTION.closedRequestDays);
  const linkCutoff = retentionCutoff(now, RETENTION.expiredLinkGraceDays);

  const [agentRuns, pipelineEvents, closedRequests, expiredLinks] = await Promise.all([
    db.agentRun.deleteMany({ where: { createdAt: { lt: operationalCutoff } } }),
    db.pipelineEvent.deleteMany({ where: { createdAt: { lt: operationalCutoff } } }),
    db.request.deleteMany({
      where: {
        status: { in: ["DONE", "FAILED"] },
        updatedAt: { lt: requestCutoff },
      },
    }),
    db.stakeholderLink.deleteMany({
      where: { expiresAt: { lt: linkCutoff } },
    }),
  ]);

  return {
    agentRuns: agentRuns.count,
    pipelineEvents: pipelineEvents.count,
    closedRequests: closedRequests.count,
    expiredLinks: expiredLinks.count,
  };
}
