import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { countAttention } from "@/lib/attention";
import { statusLabel } from "@/lib/pipeline-view";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const user = await requireUser();

  const [total, attentionCount, done, recent, company, memberCount, repoCount, projectCount, jira] =
    await Promise.all([
      db.request.count({ where: { companyId: user.companyId } }),
      countAttention(user.companyId),
      db.request.count({ where: { companyId: user.companyId, status: "DONE" } }),
      db.request.findMany({
        where: { companyId: user.companyId },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      db.company.findUnique({ where: { id: user.companyId } }),
      db.membership.count({ where: { companyId: user.companyId } }),
      db.repo.count({ where: { companyId: user.companyId } }),
      db.project.count({ where: { companyId: user.companyId } }),
      db.jiraConnection.findUnique({ where: { companyId: user.companyId }, select: { id: true } }),
    ]);

  const firstName = user.name?.split(" ")[0] || "there";
  const setup = [
    {
      done: Boolean(company?.githubConnected),
      label: "Connect GitHub",
      href: company?.githubConnected ? "/settings#github" : "/api/oauth/github/start",
      hint: "Lets Baton read the repo and open pull requests.",
    },
    {
      done: repoCount > 0,
      label: "Add a repository",
      href: "/settings#repos",
      hint: "Choose the repo the pipeline may read and commit to.",
    },
    {
      done: projectCount > 0,
      label: "Create a project",
      href: "/projects",
      hint: "Pairs the repo with a Jira project and the requirements baseline.",
    },
    {
      done: Boolean(jira),
      label: "Connect Jira",
      href: "/integrations/jira",
      hint: "Files product and delivery tickets under your existing epic.",
    },
    {
      done: Boolean(company?.appBaseUrl && company?.previewUrlTemplate),
      label: "Configure browser verification",
      href: "/settings#runtime",
      hint: "Set the app URL, branch preview template and a test account.",
    },
    {
      done: memberCount > 1,
      label: "Invite the team",
      href: "/members",
      hint: "BAs, product, developers and QA each get their own role.",
    },
  ];
  const setupDone = setup.filter((item) => item.done).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>
            {company?.name ?? "Your workspace"}
          </h1>
          <p className="lede">
            Good to see you, {firstName}. Start with the next change, or pick up
            one that is waiting.
          </p>
        </div>
        <Link href="/requests/new" className="btn">
          New request
        </Link>
      </header>

      <div className="grid cols-3" style={{ marginBottom: 14 }}>
        <Link
          href="/inbox"
          className="stat"
          style={{ display: "block", color: "inherit", textDecoration: "none" }}
        >
          <div className="stat-label">Awaiting you</div>
          <div className="stat-value">{attentionCount}</div>
          <div className="stat-sub">Requests waiting on a human</div>
        </Link>
        <div className="stat">
          <div className="stat-label">Shipped</div>
          <div className="stat-value">{done}</div>
          <div className="stat-sub">Pull requests opened</div>
        </div>
        <div className="stat">
          <div className="stat-label">The team</div>
          <div className="stat-value">{memberCount}</div>
          <div className="stat-sub">People in this workspace</div>
        </div>
      </div>

      {setupDone < setup.length && (
        <section className="panel" style={{ marginBottom: 14 }}>
          <div className="panel-head">
            <div>
              <h2>Finish setting up</h2>
              <p className="muted small">
                {setupDone}/{setup.length} steps done. Baton works without these,
                but the pipeline degrades to fallbacks.
              </p>
            </div>
            <Link href="/onboarding" className="link-button">
              Open setup guide
            </Link>
          </div>
          <div className="panel-body">
            <ul className="knowledge-list">
              {setup
                .filter((item) => !item.done)
                .map((item) => (
                  <li key={item.label}>
                    <div className="knowledge-main">
                      <div className="knowledge-title">
                        <Link href={item.href}>{item.label}</Link>
                      </div>
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Recent requests</h2>
            <p className="muted small">{total} in total</p>
          </div>
          <Link href="/requests" className="link-button">
            View all
          </Link>
        </div>
        <div className="panel-body">
          {recent.length === 0 ? (
            <p className="muted">
              Nothing yet. <Link href="/requests/new">Start the first interview →</Link>
            </p>
          ) : (
            <table>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/requests/${r.id}`}>{r.title}</Link>
                    </td>
                    <td style={{ width: 170 }}>
                      <span className="badge status">{statusLabel(r.status)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

    </div>
  );
}
