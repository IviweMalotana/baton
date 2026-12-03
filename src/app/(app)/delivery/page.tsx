import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { isActive, statusLabel } from "@/lib/pipeline-view";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

/**
 * Company-wide delivery queue: every request that is in (or past) the build,
 * QA and pull-request stages. Full per-request evidence still lives on the
 * request detail page; this is the cross-request view.
 */

const DELIVERY_STATUSES = [
  "BUILDING",
  "TESTING",
  "BUGFIX_REVIEW",
  "REGRESSION",
  "PR_CREATED",
  "DONE",
  "FAILED",
] as const;

const CHECK_LABEL: Record<string, string> = {
  acceptance: "acceptance",
  bugfix: "bug fix",
  regression: "regression",
};

interface CheckRow {
  kind: string;
  passed: boolean;
  createdAt: Date;
}

interface CheckSummary {
  total: number;
  passed: number;
  latest: { kind: string; passed: boolean } | null;
}

function summarizeChecks(checks: CheckRow[]): CheckSummary {
  const latest = [...checks].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  )[0];
  return {
    total: checks.length,
    passed: checks.filter((check) => check.passed).length,
    latest: latest ? { kind: latest.kind, passed: latest.passed } : null,
  };
}

/**
 * Lower is more urgent: failed work first, then anything still moving through
 * delivery, then requests that already have a PR (or are done).
 */
function urgencyGroup(status: string): number {
  if (status === "FAILED") return 0;
  if (status === "PR_CREATED" || status === "DONE") return 2;
  return 1;
}

function shortMessage(message: string): string {
  const trimmed = message.trim().replace(/\s+/g, " ");
  return trimmed.length > 110 ? `${trimmed.slice(0, 109)}…` : trimmed;
}

export default async function DeliveryPage() {
  const user = await requireUser();

  const requests = await db.request.findMany({
    where: {
      companyId: user.companyId,
      OR: [
        { status: { in: [...DELIVERY_STATUSES] } },
        { build: { isNot: null } },
        { pullReq: { isNot: null } },
        { checks: { some: {} } },
      ],
    },
    include: {
      build: { select: { branch: true } },
      pullReq: { select: { number: true, url: true, title: true } },
      checks: { select: { kind: true, passed: true, createdAt: true } },
      events: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { stage: true, message: true },
      },
    },
  });

  const rows = [...requests].sort(
    (a, b) =>
      urgencyGroup(a.status) - urgencyGroup(b.status) ||
      b.updatedAt.getTime() - a.updatedAt.getTime()
  );

  const anyActive = rows.some((row) => isActive(row.status));

  return (
    <div className="page">
      {anyActive && <AutoRefresh />}

      <header className="page-head">
        <div>
          <h1>Delivery</h1>
          <p className="lede">
            Every request in build, QA and pull request — most urgent first.
          </p>
        </div>
      </header>

      {rows.length === 0 ? (
        <p className="muted">No requests in delivery yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Request</th>
              <th>Status</th>
              <th>Change</th>
              <th>QA</th>
              <th>Latest event</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((request) => {
              const qa = summarizeChecks(request.checks);
              const latestEvent = request.events[0] ?? null;
              return (
                <tr key={request.id}>
                  <td>
                    <Link href={`/requests/${request.id}`}>{request.title}</Link>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        request.status === "FAILED" ? "bug" : "status"
                      }`}
                    >
                      {statusLabel(request.status)}
                    </span>
                  </td>
                  <td className="small">
                    {request.build ? (
                      <span className="mono" style={{ wordBreak: "break-all" }}>
                        {request.build.branch}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                    {request.pullReq && (
                      <div style={{ marginTop: 4 }}>
                        <a
                          href={request.pullReq.url}
                          target="_blank"
                          rel="noreferrer"
                          title={request.pullReq.title}
                        >
                          {request.pullReq.number
                            ? `PR #${request.pullReq.number} ↗`
                            : "Pull request ↗"}
                        </a>
                      </div>
                    )}
                  </td>
                  <td className="small">
                    {qa.total === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        <span>
                          {qa.passed}/{qa.total} passed
                        </span>
                        {qa.latest && (
                          <div className="small muted" style={{ marginTop: 4 }}>
                            Latest {CHECK_LABEL[qa.latest.kind] ?? qa.latest.kind}:{" "}
                            {qa.latest.passed ? "passed" : "failed"}
                          </div>
                        )}
                      </>
                    )}
                  </td>
                  <td className="small">
                    {latestEvent ? (
                      <>
                        <span className="mono muted">{latestEvent.stage}</span>
                        <div className="small muted" style={{ marginTop: 2 }}>
                          {shortMessage(latestEvent.message)}
                        </div>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
