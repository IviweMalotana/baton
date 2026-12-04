import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { statusLabel } from "@/lib/pipeline-view";

export const dynamic = "force-dynamic";

const AGENTS = [
  { role: "ba", label: "BA", blurb: "Shapes the brief, gates the work." },
  { role: "product", label: "Product", blurb: "Decides now, next, later, no." },
  { role: "ux", label: "UX", blurb: "Flow, states and components." },
  { role: "copy", label: "Copy", blurb: "Every label and message." },
  { role: "frontend", label: "Frontend", blurb: "Components, state, accessibility." },
  { role: "backend", label: "Backend", blurb: "Data, API, permissions." },
  { role: "devops", label: "DevOps", blurb: "Deploy, observe, roll back." },
  { role: "qa", label: "QA", blurb: "Test plan and traceability." },
  { role: "release", label: "Release", blurb: "Customer and technical notes." },
  { role: "docs", label: "Docs", blurb: "Help articles and FAQs." },
] as const;

function timeAgo(date: Date): string {
  const seconds = Math.max(1, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default async function Workspace({
  searchParams,
}: {
  searchParams?: { agent?: string };
}) {
  const user = await requireUser();
  const selected = AGENTS.find((agent) => agent.role === searchParams?.agent) ?? null;

  const [company, jira, runs, tasks, requests] = await Promise.all([
    db.company.findUnique({
      where: { id: user.companyId },
      select: { name: true, plan: true, billingStatus: true, githubConnected: true, githubLogin: true },
    }),
    db.jiraConnection.findUnique({ where: { companyId: user.companyId }, select: { id: true } }),
    db.agentRun.findMany({
      where: { request: { companyId: user.companyId } },
      orderBy: { startedAt: "desc" },
      take: 16,
      select: {
        id: true,
        role: true,
        status: true,
        step: true,
        model: true,
        startedAt: true,
        request: { select: { id: true, title: true } },
      },
    }),
    db.deliveryTask.findMany({
      where: { request: { companyId: user.companyId } },
      orderBy: { updatedAt: "desc" },
      take: 8,
      select: {
        id: true,
        role: true,
        title: true,
        status: true,
        request: { select: { id: true, title: true } },
      },
    }),
    db.request.findMany({
      where: { companyId: user.companyId },
      orderBy: { updatedAt: "desc" },
      take: 6,
      select: {
        id: true,
        title: true,
        status: true,
        updatedAt: true,
        brd: { select: { id: true } },
        prototype: { select: { id: true } },
        diagrams: { select: { id: true } },
        pullReq: { select: { url: true } },
        deliveryTasks: { select: { status: true } },
      },
    }),
  ]);

  const running = runs.find((run) => run.status === "running") ?? null;
  const selectedRuns = selected ? runs.filter((run) => run.role === selected.role) : runs.slice(0, 6);
  const selectedTasks = selected ? tasks.filter((task) => task.role === selected.role) : [];
  const lastRun = runs[0] ?? null;

  const radius = 134;
  const step = 360 / AGENTS.length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>{user.name?.split(" ")[0] ?? "Baton"}</h1>
        </div>
        <Link href="/requests/new" className="btn">
          New request
        </Link>
      </header>

      <section className="agent-room" aria-label="Agents">
        <div className="agent-ring">
          <div className="agent-core">
            <span className="small muted">{running ? "Working" : "Ready"}</span>
            <strong>{running ? (AGENTS.find((a) => a.role === running.role)?.label ?? running.role) : "Your BA"}</strong>
            <span className="small muted">
              {running ? running.step : lastRun ? `last: ${timeAgo(lastRun.startedAt)}` : "no runs yet"}
            </span>
          </div>
          {AGENTS.map((agent, index) => {
            const angle = index * step - 90;
            const active = selected?.role === agent.role;
            return (
              <Link
                key={agent.role}
                href={active ? "/dashboard" : `/dashboard?agent=${agent.role}`}
                className={`agent-node${active ? " active" : ""}`}
                style={{
                  transform: `rotate(${angle}deg) translate(${radius}px) rotate(${-angle}deg)`,
                }}
                title={agent.blurb}
              >
                {agent.label}
              </Link>
            );
          })}
        </div>
      </section>

      <p className="agent-blurb small muted">
        {selected ? selected.blurb : "Pick an agent. Each one keeps its own log and deliverables."}
      </p>

      <div className="agent-columns">
        <section>
          <div className="panel-head">
            <h2>{selected ? `${selected.label} runs` : "Recent runs"}</h2>
            <span className="badge">{selectedRuns.length}</span>
          </div>
          {selectedRuns.length === 0 ? (
            <p className="small muted">Nothing yet.</p>
          ) : (
            <ul className="agent-log">
              {selectedRuns.map((run) => (
                <li key={run.id}>
                  <span className={`dot ${run.status}`} aria-hidden />
                  <div>
                    <div className="small">
                      <Link href={`/requests/${run.request.id}`}>{run.request.title}</Link>
                    </div>
                    <div className="small muted">
                      {run.step || run.role} · {timeAgo(run.startedAt)} · {run.model ?? "—"}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {selectedTasks.length > 0 && (
            <>
              <div className="panel-head" style={{ marginTop: 24 }}>
                <h2>Handoffs</h2>
                <span className="badge">{selectedTasks.length}</span>
              </div>
              <ul className="agent-log">
                {selectedTasks.map((task) => (
                  <li key={task.id}>
                    <span className={`dot ${task.status === "validated" ? "done" : "running"}`} aria-hidden />
                    <div>
                      <div className="small">
                        <Link href={`/requests/${task.request.id}`}>{task.title}</Link>
                      </div>
                      <div className="small muted">
                        {task.status} · {task.request.title}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section>
          <div className="panel-head">
            <h2>Deliverables</h2>
            <span className="badge">{requests.length}</span>
          </div>
          <ul className="agent-log">
            {requests.map((request) => {
              const validated = request.deliveryTasks.filter((t) => t.status === "validated").length;
              const marks = [
                request.brd ? "BRD" : null,
                request.diagrams.length > 0 ? `${request.diagrams.length} diagrams` : null,
                request.prototype ? "prototype" : null,
                request.deliveryTasks.length > 0 ? `${validated}/${request.deliveryTasks.length} handoffs` : null,
                request.pullReq ? "PR" : null,
              ].filter(Boolean);
              return (
                <li key={request.id}>
                  <span className={`dot ${request.status === "DONE" ? "done" : request.status === "FAILED" ? "error" : "running"}`} aria-hidden />
                  <div>
                    <div className="small">
                      <Link href={`/requests/${request.id}`}>{request.title}</Link>
                    </div>
                    <div className="small muted">
                      {statusLabel(request.status)} · {marks.join(" · ") || "in intake"}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="panel-head" style={{ marginTop: 24 }}>
            <h2>Connections</h2>
          </div>
          <ul className="agent-log">
            <li>
              <span className={`dot ${company?.githubConnected ? "done" : "error"}`} aria-hidden />
              <div className="small">
                GitHub · {company?.githubConnected ? `connected${company.githubLogin ? ` as @${company.githubLogin}` : ""}` : "not connected"}
                {" · "}
                <Link href="/connections">manage</Link>
              </div>
            </li>
            <li>
              <span className={`dot ${jira ? "done" : "error"}`} aria-hidden />
              <div className="small">
                Jira · {jira ? "connected" : "not connected"} · <Link href="/connections">manage</Link>
              </div>
            </li>
            <li>
              <span className={`dot ${company?.billingStatus === "active" ? "done" : "running"}`} aria-hidden />
              <div className="small">
                {company?.plan ?? "explorer"} · {company?.billingStatus ?? "inactive"} ·{" "}
                <Link href="/settings/billing">billing</Link>
              </div>
            </li>
          </ul>
        </section>
      </div>

      <footer className="agent-foot small muted">
        <Link href="/settings">Account</Link> · <Link href="/settings/billing">Billing</Link> ·{" "}
        <Link href="/terms">Terms</Link> · <Link href="/settings/security">Security</Link>
      </footer>
    </div>
  );
}
