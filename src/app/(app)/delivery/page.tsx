import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { isActive, statusLabel } from "@/lib/pipeline-view";
import { roleLabel } from "@/lib/agents/deliveryTeam";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

const DELIVERY_STATUSES = [
  "TEAM_PLANNING",
  "AWAITING_TEAM_VALIDATION",
  "BUILDING",
  "TESTING",
  "BUGFIX_REVIEW",
  "REGRESSION",
  "PR_CREATED",
  "DONE",
  "FAILED",
] as const;

const DECISION_ORDER: Record<string, number> = {
  NOW: 0,
  NEXT: 1,
  LATER: 2,
  NO: 3,
  REVIEW: 4,
};

const TASK_STATUSES = ["drafted", "changes", "validated"] as const;

const CHECK_LABEL: Record<string, string> = {
  acceptance: "acceptance",
  bugfix: "bug fix",
  regression: "regression",
};

function urgencyGroup(status: string): number {
  if (status === "FAILED") return 0;
  if (status === "PR_CREATED" || status === "DONE") return 2;
  return 1;
}

function shortMessage(message: string): string {
  const trimmed = message.trim().replace(/\s+/g, " ");
  return trimmed.length > 110 ? `${trimmed.slice(0, 109)}…` : trimmed;
}

function decisionTone(decision: string): string {
  if (decision === "NOW") return "ok";
  if (decision === "NO") return "bug";
  if (decision === "NEXT" || decision === "LATER") return "status";
  return "role";
}

export default async function DeliveryPage() {
  const user = await requireUser();

  const requests = await db.request.findMany({
    where: { companyId: user.companyId },
    orderBy: { updatedAt: "desc" },
    take: 120,
    include: {
      build: { select: { branch: true } },
      pullReq: { select: { number: true, url: true, title: true } },
      checks: { select: { kind: true, passed: true, createdAt: true } },
      productDecision: true,
      deliveryTasks: { orderBy: { sortOrder: "asc" } },
      events: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { stage: true, message: true },
      },
    },
  });

  const productQueue = requests
    .filter((request) => request.productDecision)
    .sort(
      (a, b) =>
        (DECISION_ORDER[a.productDecision?.decision ?? "REVIEW"] ?? 9) -
          (DECISION_ORDER[b.productDecision?.decision ?? "REVIEW"] ?? 9) ||
        b.updatedAt.getTime() - a.updatedAt.getTime()
    )
    .slice(0, 30);

  const sprintRequests = requests.filter((request) => request.deliveryTasks.length > 0);
  const tasks = sprintRequests.flatMap((request) =>
    request.deliveryTasks.map((task) => ({ ...task, request }))
  );
  const taskGroups = TASK_STATUSES.map((status) => ({
    status,
    items: tasks
      .filter((task) => task.status === status)
      .sort((a, b) => b.request.updatedAt.getTime() - a.request.updatedAt.getTime()),
  }));

  const deliveryRows = requests
    .filter(
      (request) =>
        DELIVERY_STATUSES.includes(request.status as (typeof DELIVERY_STATUSES)[number]) ||
        Boolean(request.build) ||
        Boolean(request.pullReq) ||
        request.checks.length > 0
    )
    .sort(
      (a, b) =>
        urgencyGroup(a.status) - urgencyGroup(b.status) ||
        b.updatedAt.getTime() - a.updatedAt.getTime()
    );

  const anyActive = deliveryRows.some((row) => isActive(row.status));

  return (
    <div className="page">
      {anyActive && <AutoRefresh />}

      <header className="page-head">
        <h1>Delivery</h1>
      </header>

      <section>
        <div className="panel-head">
          <h2>Product queue</h2>
          <span className="badge">{productQueue.length}</span>
        </div>
        {productQueue.length === 0 ? (
          <p className="muted small">No product decisions yet.</p>
        ) : (
          <table className="audit-table">
            <thead>
              <tr>
                <th>Decision</th>
                <th>Request</th>
                <th>Value / risk / confidence</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {productQueue.map((request) => {
                const decision = request.productDecision!;
                return (
                  <tr key={request.id}>
                    <td>
                      <span className={`badge ${decisionTone(decision.decision)}`}>
                        {decision.decision}
                      </span>
                    </td>
                    <td>
                      <Link href={`/requests/${request.id}`}>{request.title}</Link>
                    </td>
                    <td className="small muted">
                      {decision.value ?? "—"} / {decision.risk ?? "—"} /{" "}
                      {decision.confidence ?? "—"}
                    </td>
                    <td className="small muted">
                      {decision.validatedAt ? "Accepted" : "Awaiting BA"}
                      {decision.rationale ? ` · ${shortMessage(decision.rationale)}` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section style={{ marginTop: 40 }}>
        <div className="panel-head">
          <h2>Sprint board</h2>
          <span className="badge">{tasks.length} handoffs</span>
        </div>
        {tasks.length === 0 ? (
          <p className="muted small">No specialist handoffs yet.</p>
        ) : (
          <div className="grid cols-3">
            {taskGroups.map((group) => (
              <div key={group.status}>
                <div className="section-heading">
                  {group.status === "drafted"
                    ? "Drafted"
                    : group.status === "changes"
                      ? "Changes"
                      : "Validated"}
                  <span className="badge role">{group.items.length}</span>
                </div>
                <ul className="knowledge-list">
                  {group.items.slice(0, 30).map((task) => (
                    <li key={task.id}>
                      <div className="knowledge-main">
                        <div className="knowledge-title">
                          <span className="badge role">{roleLabel(task.role)}</span>
                        </div>
                        <Link
                          href={`/requests/${task.request.id}`}
                          className="small"
                        >
                          {task.request.title}
                        </Link>
                        <p className="small muted" style={{ marginTop: 2 }}>
                          {task.title}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <section style={{ marginTop: 40 }}>
        <div className="panel-head">
          <h2>Build &amp; QA</h2>
          <span className="badge">{deliveryRows.length}</span>
        </div>
        {deliveryRows.length === 0 ? (
          <p className="muted small">No requests in delivery yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="audit-table">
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
                {deliveryRows.map((request) => {
                  const passed = request.checks.filter((check) => check.passed).length;
                  const latestCheck = [...request.checks].sort(
                    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
                  )[0];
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
                        {request.checks.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          <>
                            <span>
                              {passed}/{request.checks.length} passed
                            </span>
                            {latestCheck && (
                              <div className="small muted" style={{ marginTop: 4 }}>
                                Latest {CHECK_LABEL[latestCheck.kind] ?? latestCheck.kind}:{" "}
                                {latestCheck.passed ? "passed" : "failed"}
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
          </div>
        )}
      </section>
    </div>
  );
}
