import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { features } from "@/lib/env";
import { can } from "@/lib/auth";
import { disconnectGithub, scanCodebase } from "@/app/actions/company";
import { startBaselineAction } from "@/app/actions/baseline";
import { ConnectGithubButton } from "@/components/ConnectGithubButton";
import { BaselineProgress } from "@/components/BaselineProgress";

export const dynamic = "force-dynamic";

export default async function ConnectionsPage({
  searchParams,
}: {
  searchParams?: { scan?: string };
}) {
  const user = await requireUser();
  const [company, jira] = await Promise.all([
    db.company.findUnique({
      where: { id: user.companyId },
      select: {
        githubConnected: true,
        githubLogin: true,
        githubDefaultRepo: true,
      },
    }),
    db.jiraConnection.findUnique({
      where: { companyId: user.companyId },
      select: { baseUrl: true },
    }),
  ]);
  const manage = can.manageCompany(user.role);
  const githubConnected = Boolean(company?.githubConnected);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Connections</p>
          <h1>Hook it up</h1>
        </div>
      </header>

      <section className="panel">
        <div className="panel-head">
          <h2>GitHub</h2>
          {githubConnected ? (
            <span className="badge ok">Connected</span>
          ) : (
            <span className="badge">Not connected</span>
          )}
        </div>
        <div className="panel-body stack">
          <p className="small muted">
            Baton reads the repository, indexes its components, routes and data,
            learns the design system and the existing requirements, and (when
            connected) the Jira language — so later briefs and stories start
            from how this team already works.
          </p>
          {searchParams?.scan === "started" && (
            <p className="small">Baseline started. Progress is below; this can take a few minutes.</p>
          )}
          {searchParams?.scan === "not-connected" && (
            <p className="small">Connect GitHub first.</p>
          )}
          {githubConnected ? (
            <>
              <p className="small">
                {company?.githubLogin ? `@${company.githubLogin}` : "Account connected"}
                {company?.githubDefaultRepo ? ` · ${company.githubDefaultRepo}` : " · no default repo yet"}
              </p>
              <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                {manage && (
                  <form action={scanCodebase}>
                    <button className="btn small" type="submit">
                      Run baseline
                    </button>
                  </form>
                )}
                <Link href="/settings#repos" className="btn secondary small">
                  Choose repository
                </Link>
                {manage && (
                  <form action={disconnectGithub}>
                    <button className="btn secondary small" type="submit">
                      Disconnect GitHub
                    </button>
                  </form>
                )}
              </div>
            </>
          ) : (
            <>
              <div>
                {manage ? (
                  <ConnectGithubButton connected={false} />
                ) : (
                  <span className="small muted">
                    Only an owner or admin can connect GitHub.
                  </span>
                )}
              </div>
              {!features.github && (
                <p className="small muted">
                  OAuth is not configured on this deployment yet.
                </p>
              )}
            </>
          )}
        </div>
      </section>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <h2>Baseline</h2>
          <span className="badge">Learn first</span>
        </div>
        <div className="panel-body stack">
          <p className="small muted" style={{ margin: 0 }}>
            Baton reads the repository, its design system, the existing
            requirements corpus and the Jira language once, before the first
            request. You can leave this page while it runs.
          </p>
          <BaselineProgress />
          {manage && githubConnected && (
            <form action={startBaselineAction}>
              <button className="btn small" type="submit">
                Run full baseline
              </button>
            </form>
          )}
          {!githubConnected && (
            <p className="small muted" style={{ margin: 0 }}>
              Connect GitHub first. The baseline needs a repository to read.
            </p>
          )}
        </div>
      </section>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <h2>Jira</h2>
          {jira ? <span className="badge ok">Connected</span> : <span className="badge">Not connected</span>}
        </div>
        <div className="panel-body stack">
          <p className="small muted">
            Delivery tickets are filed in the project linked to a request.
          </p>
          <p className="small">
            {jira ? jira.baseUrl : "No Jira site connected."}
          </p>
          <div>
            <Link href="/integrations/jira" className="btn secondary small">
              {jira ? "Manage Jira" : "Connect Jira"}
            </Link>
          </div>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <h2>Model and voice</h2>
        </div>
        <div className="panel-body stack">
          <p className="small">
            AI · {features.ai ? "configured" : "not configured"} ·{" "}
            <Link href="/settings">model routing</Link>
          </p>
          <p className="small">
            Live transcription · {features.deepgram ? "configured" : "not configured"}
          </p>
        </div>
      </section>

      <footer className="agent-foot small muted">
        <Link href="/dashboard">Workspace</Link>
        <Link href="/settings">Settings</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
