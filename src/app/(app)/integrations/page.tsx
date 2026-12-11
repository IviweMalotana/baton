import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { AGENT_ROLES, type AgentRole } from "@/lib/domain";
import { features } from "@/lib/env";
import { activeModel, activeProvider } from "@/lib/ai/text";

export const dynamic = "force-dynamic";

/**
 * Integrations hub — one page the user visits to confirm every external
 * dependency is wired: GitHub, Jira, AI provider, Playwright. Each row shows
 * current state and links to the control that actually changes it.
 */
export default async function IntegrationsPage() {
  const user = await requireUser();
  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: {
      githubConnected: true,
      githubLogin: true,
      githubDefaultRepo: true,
      appBaseUrl: true,
      previewUrlTemplate: true,
      appLoginPath: true,
      appTestEmail: true,
      appTestPasswordCipher: true,
      requireBrowserVerification: true,
      modelRouting: true,
      jira: {
        select: { baseUrl: true, email: true, cloudId: true, updatedAt: true },
      },
    },
  });

  const routing = parseRouting(company?.modelRouting ?? null);
  const githubConnected = Boolean(company?.githubConnected);
  const provider = activeProvider();
  const fallbackLabel =
    provider === "none" ? "default" : `default (${provider}:${activeModel()})`;

  return (
    <div className="container">
      <div className="page-header">
        <h1>Integrations</h1>
        <p className="muted">
          GitHub, Jira, your AI provider, and Playwright. Keep each one green
          — the pipeline fails forward (template BRD, review-only QA) when
          one is down, but you lose the real behaviour.
        </p>
      </div>

      <section className="card" id="github">
        <div className="row">
          <h2 style={{ margin: 0 }}>GitHub</h2>
          <span className="spacer" />
          <span className={`badge ${githubConnected ? "ok" : ""}`}>
            {githubConnected ? "Connected" : "Not connected"}
          </span>
        </div>
        {githubConnected ? (
          <>
            <ul className="small">
              <li>Account: <span className="mono">{company?.githubLogin ?? "unknown"}</span></li>
              <li>Default repo: <span className="mono">{company?.githubDefaultRepo ?? "none selected"}</span></li>
            </ul>
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <Link href="/settings#repos" className="btn secondary small">
                Manage repositories
              </Link>
              <Link href="/settings#github" className="btn secondary small">
                Manage connection
              </Link>
              {company?.githubDefaultRepo && (
                <a
                  href={`https://github.com/${company.githubDefaultRepo}`}
                  className="btn secondary small"
                  target="_blank"
                  rel="noreferrer"
                >
                  Open default repo ↗
                </a>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="muted small">
              Not connected. MyLittleBA reads your repo while it plans and commits to
              a branch only after you approve. Connect the account that can push
              to the app repo.
            </p>
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <a href="/api/oauth/github/start" className="btn">
                Connect GitHub
              </a>
              <Link href="/settings#github" className="btn secondary small">
                GitHub settings
              </Link>
            </div>
            {!features.github && (
              <p className="muted small">
                GitHub OAuth isn&apos;t configured on this deployment
                (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).
              </p>
            )}
          </>
        )}
      </section>

      <section className="card" id="jira">
        <div className="row">
          <h2 style={{ margin: 0 }}>Jira</h2>
          <span className="spacer" />
          <span className={`badge ${company?.jira ? "ok" : ""}`}>
            {company?.jira ? "Connected" : "Not connected"}
          </span>
          <Link href="/integrations/jira" className="btn secondary small">
            {company?.jira ? "Reconnect" : "Connect"}
          </Link>
        </div>
        {company?.jira ? (
          <ul className="small">
            <li>Site: <span className="mono">{company.jira.baseUrl}</span></li>
            <li>Account: <span className="mono">{company.jira.email}</span></li>
            {company.jira.cloudId && <li>Cloud id: <span className="mono">{company.jira.cloudId}</span></li>}
          </ul>
        ) : (
          <p className="muted small">
            Not connected. MyLittleBA reads Jira projects, epics and tickets — and
            links each MyLittleBA request to its Jira issue — once you add a site
            URL + API token.
          </p>
        )}
      </section>

      <section className="card" id="ai-routing">
        <div className="row">
          <h2 style={{ margin: 0 }}>AI model routing</h2>
          <span className="spacer" />
          <Link href="/settings#runtime" className="btn secondary small">
            Change in settings
          </Link>
        </div>
        <p className="small muted">
          Each agent can run on a different provider:model, so classification
          and extraction stay cheap while senior-BA reasoning uses the stronger
          tier. Blank roles use the deployment default.
        </p>
        <table className="table">
          <thead><tr><th>Agent</th><th>Provider : model</th></tr></thead>
          <tbody>
            {AGENT_ROLES.map((role) => (
              <tr key={role}>
                <td className="mono small">{role}</td>
                <td className="mono small">{routing[role] ?? fallbackLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card" id="playwright">
        <div className="row">
          <h2 style={{ margin: 0 }}>Playwright</h2>
          <span className="spacer" />
          <span className={`badge ${company?.requireBrowserVerification ? "ok" : ""}`}>
            {company?.requireBrowserVerification ? "Required" : "Optional"}
          </span>
          <Link href="/settings#runtime" className="btn secondary small">
            Manage in settings
          </Link>
        </div>
        <ul className="small">
          <li>App base URL: <span className="mono">{company?.appBaseUrl ?? "—"}</span></li>
          <li>Preview template: <span className="mono">{company?.previewUrlTemplate ?? "—"}</span></li>
          <li>Login path: <span className="mono">{company?.appLoginPath ?? "—"}</span></li>
          <li>Test account: <span className="mono">{company?.appTestEmail ?? "not set"}</span></li>
          <li>
            Test password:{" "}
            <span className="mono">
              {company?.appTestPasswordCipher ? "saved (encrypted)" : "not set"}
            </span>
          </li>
        </ul>
        <p className="small muted">
          {company?.requireBrowserVerification
            ? "A failed or missing browser run blocks the PR."
            : "When no browser run is possible, MyLittleBA accepts on code review and labels it as such."}
        </p>
      </section>

      <section className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Workspace</h2>
          <span className="spacer" />
          <Link href="/members" className="btn secondary small">
            Team
          </Link>
          <Link href="/knowledge" className="btn secondary small">
            Knowledge
          </Link>
        </div>
        <p className="small muted">
          Who can see and run the work, and the company context MyLittleBA reads
          before it interviews anyone.
        </p>
      </section>
    </div>
  );
}

function parseRouting(json: string | null): Partial<Record<AgentRole, string>> {
  if (!json) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return {};
    const record = parsed as Record<string, unknown>;
    const result: Partial<Record<AgentRole, string>> = {};
    for (const role of AGENT_ROLES) {
      const value = record[role];
      if (typeof value === "string" && value) result[role] = value;
    }
    return result;
  } catch {
    return {};
  }
}
