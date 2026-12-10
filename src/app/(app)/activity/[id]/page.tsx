import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { roleLabel } from "@/lib/agents/deliveryTeam";

export const dynamic = "force-dynamic";

function formatTime(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

export default async function ActivityDetail(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const user = await requireUser();
  const run = await db.agentRun.findFirst({
    where: { id: params.id, request: { companyId: user.companyId } },
    include: {
      request: {
        include: {
          brd: true,
          prototype: true,
          diagrams: { orderBy: { kind: "asc" } },
          deliveryTasks: { orderBy: { sortOrder: "asc" } },
          checks: { orderBy: { createdAt: "desc" } },
          pullReq: true,
          build: true,
        },
      },
    },
  });
  if (!run) notFound();

  const request = run.request;
  const roleTasks = request.deliveryTasks.filter((task) => task.role === run.role);

  return (
    <div className="page">
      <div className="small muted" style={{ marginBottom: 18 }}>
        <Link href="/activity">← Activity</Link>
      </div>

      <header className="page-head">
        <div>
          <p className="eyebrow">
            {roleLabel(run.role)} · {formatTime(run.startedAt)}
          </p>
          <h1>{run.step || roleLabel(run.role)}</h1>
          <p className="lede">
            <Link href={`/requests/${request.id}`}>{request.title}</Link>
          </p>
        </div>
        <span className={`badge ${run.status === "done" ? "ok" : run.status === "error" ? "bug" : ""}`}>
          {run.status}
        </span>
      </header>

      <section>
        <div className="panel-head">
          <h2>Run</h2>
        </div>
        <table className="audit-table">
          <tbody>
            <tr>
              <td className="small muted">Agent</td>
              <td className="small">{roleLabel(run.role)}</td>
            </tr>
            <tr>
              <td className="small muted">Step</td>
              <td className="small">{run.step || "—"}</td>
            </tr>
            <tr>
              <td className="small muted">Model</td>
              <td className="small mono">{run.model ?? "—"}</td>
            </tr>
            <tr>
              <td className="small muted">Started</td>
              <td className="small mono">{formatTime(run.startedAt)}</td>
            </tr>
            <tr>
              <td className="small muted">Finished</td>
              <td className="small mono">
                {run.finishedAt ? formatTime(run.finishedAt) : "still running"}
              </td>
            </tr>
            {run.error && (
              <tr>
                <td className="small muted">Error</td>
                <td className="small" style={{ color: "var(--danger)" }}>
                  {run.error}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section style={{ marginTop: 32 }}>
        <div className="panel-head">
          <h2>Outcome</h2>
        </div>

        {roleTasks.length > 0 && (
          <div className="stack" style={{ marginBottom: 20 }}>
            {roleTasks.map((task) => (
              <div key={task.id}>
                <p className="small" style={{ marginBottom: 4 }}>
                  <strong>{task.title}</strong> · {task.status} · {task.model ?? "—"}
                </p>
                <details>
                  <summary className="small" style={{ cursor: "pointer" }}>
                    Output
                  </summary>
                  <pre>{task.output || "(no output recorded)"}</pre>
                </details>
              </div>
            ))}
          </div>
        )}

        {run.role === "ba" && request.diagrams.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <p className="small muted">{request.diagrams.length} diagrams written to the request.</p>
            <ul className="small">
              {request.diagrams.map((diagram) => (
                <li key={diagram.id}>
                  {diagram.title} ·{" "}
                  <Link href={`/requests/${request.id}`}>open with the brief</Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {run.role === "ux" && request.prototype && (
          <p className="small" style={{ marginBottom: 20 }}>
            Prototype generated ·{" "}
            <a href={`/api/prototypes/${request.prototype.id}`} target="_blank" rel="noreferrer">
              open prototype ↗
            </a>
          </p>
        )}

        {run.role === "qa" && request.checks.length > 0 && (
          <ul className="small" style={{ marginBottom: 20 }}>
            {request.checks.map((check) => (
              <li key={check.id}>
                {check.kind} · {check.passed ? "passed" : "failed"} · {check.summary}
              </li>
            ))}
          </ul>
        )}

        <div className="stack">
          <p className="small">
            <strong>Request deliverables:</strong>{" "}
            {[
              request.brd ? "BRD" : null,
              request.diagrams.length ? `${request.diagrams.length} diagrams` : null,
              request.prototype ? "prototype" : null,
              request.deliveryTasks.length
                ? `${request.deliveryTasks.filter((t) => t.status === "validated").length}/${request.deliveryTasks.length} handoffs`
                : null,
              request.pullReq ? "pull request" : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Nothing yet."}
          </p>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <Link href={`/requests/${request.id}`} className="btn secondary small">
              Open request
            </Link>
            {request.pullReq && (
              <a href={request.pullReq.url} target="_blank" rel="noreferrer" className="btn secondary small">
                Pull request ↗
              </a>
            )}
          </div>
        </div>
      </section>

      <footer className="agent-foot small muted">
        <Link href="/activity">Activity</Link>
        <Link href="/dashboard">Workspace</Link>
      </footer>
    </div>
  );
}
