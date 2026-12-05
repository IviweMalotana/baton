import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { features } from "@/lib/env";
import { verifyPaystackKey } from "@/lib/billing/paystack";

export const dynamic = "force-dynamic";

function dayAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export default async function AdminPage() {
  const user = await requireUser();
  if (!user.isPlatformAdmin) notFound();

  const [
    users,
    companies,
    requests,
    signups7,
    signups30,
    runs24,
    memberships,
    requestsByStatus,
    requestsByCompany,
    jobs,
    logins,
    audit,
    paystack,
  ] = await Promise.all([
    db.user.count(),
    db.company.count(),
    db.request.count(),
    db.user.count({ where: { createdAt: { gte: dayAgo(7) } } }),
    db.user.count({ where: { createdAt: { gte: dayAgo(30) } } }),
    db.agentRun.count({ where: { startedAt: { gte: dayAgo(1) } } }),
    db.membership.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        role: true,
        createdAt: true,
        user: { select: { id: true, email: true, name: true, createdAt: true, isPlatformAdmin: true } },
        company: { select: { id: true, name: true, plan: true, billingStatus: true } },
      },
    }),
    db.request.groupBy({ by: ["status"], _count: { _all: true } }),
    db.request.groupBy({ by: ["companyId"], _count: { _all: true } }),
    db.job.groupBy({ by: ["status"], _count: { _all: true } }),
    db.auditEvent.groupBy({
      by: ["actorId"],
      where: { action: "login.succeeded", actorId: { not: null } },
      _max: { createdAt: true },
    }),
    db.auditEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 15,
      select: { id: true, action: true, actorEmail: true, target: true, createdAt: true },
    }),
    verifyPaystackKey(),
  ]);

  const requestCounts = new Map(requestsByCompany.map((row) => [row.companyId, row._count._all]));
  const statusCounts = new Map(requestsByStatus.map((row) => [row.status, row._count._all]));
  const lastLogin = new Map(
    logins.map((row) => [row.actorId as string, row._max.createdAt ?? null])
  );
  const jobCounts = new Map(jobs.map((row) => [row.status, row._count._all]));
  const failedJobs = jobCounts.get("error") ?? 0;

  const stats = [
    { label: "Users", value: users },
    { label: "Sign-ups · 7d", value: signups7 },
    { label: "Sign-ups · 30d", value: signups30 },
    { label: "Workspaces", value: companies },
    { label: "Requests", value: requests },
    { label: "Runs · 24h", value: runs24 },
  ];

  const checks = [
    { label: "AI provider", ok: features.ai },
    { label: "Paystack key", ok: paystack === "ok", note: paystack },
    { label: "GitHub OAuth", ok: features.github },
    { label: "Deepgram", ok: features.deepgram },
    { label: "Job queue", ok: failedJobs === 0, note: `${failedJobs} failed` },
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Platform</p>
          <h1>Admin</h1>
        </div>
        <span className="small muted">{user.email}</span>
      </header>

      <section>
        <div className="admin-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="admin-stat">
              <span className="small muted">{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <section style={{ marginTop: 40 }}>
        <div className="panel-head">
          <h2>Core loop</h2>
        </div>
        <ul className="agent-log">
          {[
            "DISCOVERY",
            "AWAITING_APPROVAL",
            "TEAM_PLANNING",
            "AWAITING_TEAM_VALIDATION",
            "READY_FOR_DEV",
            "BUILDING",
            "TESTING",
            "PR_CREATED",
            "DONE",
            "FAILED",
          ].map((status) => (
            <li key={status}>
              <span className={`dot ${status === "FAILED" ? "error" : status === "DONE" ? "on" : "running"}`} aria-hidden />
              <div className="small">
                {status} · {statusCounts.get(status) ?? 0}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section style={{ marginTop: 40 }}>
        <div className="panel-head">
          <h2>System</h2>
        </div>
        <ul className="agent-log">
          {checks.map((check) => (
            <li key={check.label}>
              <span className={`dot ${check.ok ? "on" : "off"}`} aria-hidden />
              <div className="small">
                {check.label} · {check.ok ? "ok" : "not configured"}
                {check.note && check.note !== (check.ok ? "ok" : "not configured") ? ` (${check.note})` : ""}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section style={{ marginTop: 40 }}>
        <div className="panel-head">
          <h2>Users</h2>
          <span className="badge">{memberships.length}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="audit-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Workspace</th>
                <th>Role</th>
                <th>Plan</th>
                <th>Requests</th>
                <th>Joined</th>
                <th>Last sign-in</th>
              </tr>
            </thead>
            <tbody>
              {memberships.map((membership) => (
                <tr key={`${membership.user.id}-${membership.company.id}`}>
                  <td className="small">
                    {membership.user.email}
                    {membership.user.isPlatformAdmin ? " · admin" : ""}
                    <div className="small muted">{membership.user.name ?? "—"}</div>
                  </td>
                  <td className="small">{membership.company.name}</td>
                  <td className="small mono">{membership.role}</td>
                  <td className="small">
                    {membership.company.plan} · {membership.company.billingStatus}
                  </td>
                  <td className="small mono">{requestCounts.get(membership.company.id) ?? 0}</td>
                  <td className="small mono">{formatDate(membership.user.createdAt)}</td>
                  <td className="small mono">
                    {lastLogin.get(membership.user.id)
                      ? formatDate(lastLogin.get(membership.user.id)!)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ marginTop: 40 }}>
        <div className="panel-head">
          <h2>Recent security events</h2>
        </div>
        <ul className="agent-log">
          {audit.map((event) => (
            <li key={event.id}>
              <span className={`dot ${event.action.includes("failed") ? "error" : "on"}`} aria-hidden />
              <div className="small">
                {event.action} · {event.actorEmail ?? "system"} · {formatDate(event.createdAt)}
                {event.target ? ` · ${event.target}` : ""}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <footer className="agent-foot small muted">
        <Link href="/dashboard">Workspace</Link>
        <Link href="/activity">Activity</Link>
        <Link href="/settings/audit">Audit</Link>
      </footer>
    </div>
  );
}
