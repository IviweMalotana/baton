import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { can } from "@/lib/auth";
import { features } from "@/lib/env";
import { AGENT_ROLES, type AgentRole } from "@/lib/domain";
import { ensureReposBackfilled, listCompanyRepos } from "@/lib/repos";
import { logout } from "@/app/actions/auth";
import { disconnectGithub } from "@/app/actions/company";
import {
  CompanyRuntimeForm,
  RepoManager,
} from "@/components/CompanySettingsForms";
import { MethodologyForm } from "@/components/MethodologyForm";
import { WritingStyleForm } from "@/components/WritingStyleForm";
import { parseMethodologySelection } from "@/lib/methodology/catalog";
import { parseWritingStyle } from "@/lib/writing-style";

export const dynamic = "force-dynamic";

const GITHUB_ERRORS: Record<string, string> = {
  github_not_configured:
    "GitHub OAuth isn't configured on this deployment. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, then restart.",
  oauth_state:
    "We couldn't confirm this GitHub sign-in started in Baton. Try connecting again.",
  oauth_failed: "GitHub didn't complete the connection. Try connecting again.",
  token_exchange:
    "GitHub rejected the sign-in. Check the OAuth app's client secret and callback URL.",
  forbidden: "Only owners and admins can connect GitHub.",
};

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

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  const user = await requireUser();
  const manage = can.manageCompany(user.role);

  const company = await db.company.findUnique({
    where: { id: user.companyId },
  });

  // Older workspaces may only carry `Company.githubDefaultRepo`; mirror it into
  // the Repo table so the manager below isn't empty.
  if (company?.githubConnected) {
    await ensureReposBackfilled({
      id: company.id,
      githubDefaultRepo: company.githubDefaultRepo,
    });
  }

  const [jira, members, knowledge, repos] = await Promise.all([
    db.jiraConnection.findUnique({ where: { companyId: user.companyId } }),
    db.membership.count({ where: { companyId: user.companyId } }),
    db.knowledgeItem.count({ where: { companyId: user.companyId } }),
    listCompanyRepos(user.companyId),
  ]);

  const connected = Boolean(company?.githubConnected);
  const routing = parseRouting(company?.modelRouting ?? null);
  const methodologySelection = parseMethodologySelection(company?.methodologyConfig ?? null);
  const writingStyle = parseWritingStyle(company?.writingStyleConfig ?? null);
  const connectedParam =
    typeof searchParams?.connected === "string" ? searchParams.connected : null;
  const errorKey =
    typeof searchParams?.error === "string" ? searchParams.error : null;
  const errorMessage = errorKey
    ? GITHUB_ERRORS[errorKey] ?? `GitHub connection failed (${errorKey}).`
    : null;

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>{company?.name ?? "Workspace"}</h1>
          <p className="lede">
            Your account, the tools Baton uses, and the people who can see the work.
          </p>
        </div>
      </header>

      {connectedParam && (
        <div className="notice" style={{ marginBottom: 14 }}>
          GitHub connected{company?.githubLogin ? ` as @${company.githubLogin}` : ""}.
          Add a repository below so Baton knows which code to change.
        </div>
      )}
      {errorMessage && (
        <div className="error" style={{ marginBottom: 14 }}>
          {errorMessage}
        </div>
      )}

      <section className="panel" id="github">
        <div className="panel-head">
          <div>
            <h2>GitHub</h2>
            <p className="muted small">
              Baton reads the repo while it plans, then commits to a branch and
              opens a PR when you approve. Nothing is written before that.
            </p>
          </div>
          <span className={`badge ${connected ? "ok" : ""}`}>
            {connected ? "Connected" : "Not connected"}
          </span>
        </div>
        <div className="panel-body stack">
          {connected ? (
            <>
              <div className="row" style={{ gap: 12 }}>
                {company?.githubAvatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    className="gh-avatar"
                    src={company.githubAvatarUrl}
                    alt=""
                    width={28}
                    height={28}
                    style={{ borderRadius: "50%" }}
                  />
                ) : null}
                <div>
                  <div>
                    Connected as{" "}
                    <span className="mono">@{company?.githubLogin ?? "unknown"}</span>
                  </div>
                  <div className="muted small">
                    Default repo:{" "}
                    <span className="mono">
                      {company?.githubDefaultRepo ?? "none selected"}
                    </span>
                  </div>
                </div>
              </div>
              <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                <a href="#repos" className="btn secondary small">
                  Manage repositories
                </a>
                {company?.githubDefaultRepo ? (
                  <a
                    href={`https://github.com/${company.githubDefaultRepo}`}
                    className="btn secondary small"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open default repo ↗
                  </a>
                ) : company?.githubLogin ? (
                  <a
                    href={`https://github.com/${company.githubLogin}`}
                    className="btn secondary small"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open on GitHub ↗
                  </a>
                ) : null}
                {manage && (
                  <form action={disconnectGithub}>
                    <button className="btn danger small" type="submit">
                      Disconnect GitHub
                    </button>
                  </form>
                )}
              </div>
              <p className="muted small">
                Disconnecting clears the stored token and default repo. Attached
                repositories stay listed so you can re-add them after reconnecting.
              </p>
            </>
          ) : (
            <>
              <p className="muted small">
                Connect the GitHub account that owns (or can push to) your app
                repo. Baton asks for repo access only; it never touches anything
                until a request is approved.
              </p>
              <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                {manage ? (
                  <a href="/api/oauth/github/start" className="btn">
                    Connect GitHub
                  </a>
                ) : (
                  <span className="muted small">
                    Ask an owner or admin to connect GitHub.
                  </span>
                )}
                {!features.github && (
                  <span className="muted small">
                    This deployment has no GitHub OAuth app configured yet
                    (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      <CompanyRuntimeForm
        appBaseUrl={company?.appBaseUrl ?? ""}
        previewUrlTemplate={company?.previewUrlTemplate ?? ""}
        appLoginPath={company?.appLoginPath ?? ""}
        appTestEmail={company?.appTestEmail ?? ""}
        hasTestPassword={Boolean(company?.appTestPasswordCipher)}
        requireBrowserVerification={Boolean(company?.requireBrowserVerification)}
        routing={routing}
        canManage={manage}
      />

      <MethodologyForm selection={methodologySelection} canManage={manage} />

      <WritingStyleForm style={writingStyle} canManage={manage} />

      <RepoManager
        repos={repos.map((repo) => ({
          id: repo.id,
          fullName: repo.fullName,
          isDefault: repo.isDefault,
        }))}
        githubConnected={connected}
        canManage={manage}
      />

      <div className="grid cols-2" style={{ marginTop: 14 }}>
        <section className="panel">
          <div className="panel-head">
            <h2>Jira</h2>
            <span className={`badge ${jira ? "ok" : ""}`}>
              {jira ? "Connected" : "Not connected"}
            </span>
          </div>
          <div className="panel-body stack">
            <p className="muted small">
              Jira is where Baton files delivery tickets. Connect a site URL and
              API token so each request links to its issues.
            </p>
            {jira && (
              <p className="muted small">
                <span className="mono">{jira.baseUrl}</span>
                {" · "}
                <span className="mono">{jira.email}</span>
              </p>
            )}
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <Link href="/integrations/jira" className="btn secondary small">
                {jira ? "Reconnect Jira" : "Connect Jira"}
              </Link>
              <Link href="/integrations" className="btn secondary small">
                Integrations
              </Link>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Company voice</h2>
            <span className="badge">{knowledge} item{knowledge === 1 ? "" : "s"}</span>
          </div>
          <div className="panel-body stack">
            <p className="muted small">
              What Baton reads before it interviews anyone: the profile, the voice,
              documents and call recordings.
            </p>
            <div>
              <Link href="/knowledge" className="btn secondary small">
                Open knowledge
              </Link>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Team</h2>
            <span className="badge">{members} member{members === 1 ? "" : "s"}</span>
          </div>
          <div className="panel-body stack">
            <p className="muted small">
              Invite BAs, product and QA. Roles decide who can run the pipeline and
              who can only read.
            </p>
            <div>
              <Link href="/members" className="btn secondary small">
                Manage team
              </Link>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Security</h2>
            <span className="badge">{features.ai ? "AI on" : "Fallback"}</span>
          </div>
          <div className="panel-body stack">
            <p className="muted small">
              Passwords are hashed with bcrypt. Sessions are signed, http-only
              cookies. Jira, GitHub and app test credentials are encrypted at rest.
              Sign-in is rate-limited and locks after repeated failures.
            </p>
            <div className="row" style={{ gap: 12 }}>
              <Link href="/settings/profile" className="btn secondary small">
                Profile
              </Link>
              <Link href="/settings/security" className="btn secondary small">
                Sessions
              </Link>
              {manage && (
                <Link href="/settings/audit" className="btn secondary small">
                  Audit log
                </Link>
              )}
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Billing</h2>
            <span className={`badge ${company?.billingStatus === "active" ? "ok" : ""}`}>
              {company?.plan ?? "explorer"} · {company?.billingStatus ?? "inactive"}
            </span>
          </div>
          <div className="panel-body stack">
            <p className="muted small">
              Plans and methodology packs are billed through Paystack. Checkout is
              verified server-side before the workspace changes.
            </p>
            <div>
              <Link href="/settings/billing" className="btn secondary small">
                Manage billing
              </Link>
            </div>
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <div>
            <h2>{user.name ?? user.email}</h2>
            <p className="muted small">{user.email} · {user.role}</p>
          </div>
          <form action={logout}>
            <button className="btn secondary small" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
