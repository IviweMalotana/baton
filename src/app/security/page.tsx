import Link from "next/link";
import type { Metadata } from "next";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Security — ${APP_NAME}`,
  description:
    "How Baton isolates workspace data, stores secrets, gates code on human approval and handles integrations. What is and is not certified.",
};

type Fact = {
  term: string;
  detail: string;
};

const FACTS: Fact[] = [
  {
    term: "Tenant isolation",
    detail:
      "Requests, projects, requirements, builds, approvals and pipeline events are read and written under the caller's company id. Worker jobs resolve their company from the request, not from browser input.",
  },
  {
    term: "Secrets at rest",
    detail:
      "GitHub access tokens, Jira API tokens and the QA test password are encrypted with AES-256-GCM, keyed from AUTH_SECRET, before they are stored. They are decrypted in the worker at the point of use and are not written to pipeline events.",
  },
  {
    term: "Human approval before code",
    detail:
      "A run stops at AWAITING_APPROVAL once the BRD is drafted. Planning, Jira tickets, branch commits, CI and the pull request start only after a person accepts or alters the BRD. The decision and the reviewer are recorded.",
  },
  {
    term: "Preview-only browser QA",
    detail:
      "Browser checks run against the per-branch preview URL and sign in with the workspace's encrypted test account. The production URL is not used for an unmerged branch. When a workspace requires browser verification, the run fails closed if no preview exists.",
  },
  {
    term: "Data export",
    detail:
      "Requirements live in your repository as .feature files, so they leave with your repo. Workspace data — requests, BRDs, approvals and pipeline events — is exported on request. There is no lock-in.",
  },
  {
    term: "Model provider",
    detail:
      "DeepSeek powers every stage: discovery, BRD, impact, planning, ticket drafting, build, review and release. Prompts carry the company profile, writing style, methodology settings and request content needed for that stage.",
  },
  {
    term: "GitHub access",
    detail:
      "GitHub OAuth requests repo and read:user. The token is used to read the default branch, create baton/<id> branches, commit requirement drafts and build diffs, read check-runs and commit statuses, and open the pull request.",
  },
  {
    term: "Jira access",
    detail:
      "Jira uses an API token you create for one account on one site, with that account's permissions: read projects and issues, create and link issues, and post status comments. Credentials are verified before they are stored.",
  },
];

export default function SecurityPage() {
  return (
    <div className="site info-page">
      <section className="site-panel">
        <header className="site-nav">
          <Link href="/" className="brand" aria-label={`${APP_NAME} home`}>
            <span className="brand-dot" aria-hidden />
            {APP_NAME}
          </Link>
          <nav className="site-links" aria-label="Primary">
            <Link href="/pricing">Pricing</Link>
            <Link href="/security">Security</Link>
            <Link href="/login">Sign in</Link>
            <Link href="/register" className="btn small">
              Start
            </Link>
          </nav>
        </header>

        <div className="info-head">
          <h1>Security</h1>
          <p>
            What is in place today, and what is not. This is an engineering
            description, not a compliance attestation.
          </p>
        </div>
      </section>

      <section className="site-panel info-block" aria-label="Controls">
        <h2>Controls</h2>
        <dl className="facts">
          {FACTS.map((fact) => (
            <div className="fact" key={fact.term}>
              <dt>{fact.term}</dt>
              <dd>{fact.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="site-panel info-block" aria-label="Not yet in place">
        <h2>Not yet in place</h2>
        <dl className="facts">
          <div className="fact">
            <dt>Certifications</dt>
            <dd>
              No SOC 2 or ISO 27001 certification, and no HIPAA attestation. No
              third-party penetration test report has been published.
            </dd>
          </div>
          <div className="fact">
            <dt>SSO / SAML</dt>
            <dd>Not implemented. Accounts sign in with email and password.</dd>
          </div>
          <div className="fact">
            <dt>Private deployment</dt>
            <dd>
              A paid Enterprise setup, quoted per workspace. Not self-serve.
            </dd>
          </div>
          <div className="fact">
            <dt>Regulated data</dt>
            <dd>
              Do not treat Baton as cleared for regulated data without a review
              of your own requirements.
            </dd>
          </div>
        </dl>
      </section>

      <footer className="site-footer">
        <span>
          © {new Date().getFullYear()} {APP_NAME}. A senior BA, on tap.
        </span>
        <nav aria-label="Footer">
          <Link href="/pricing">Pricing</Link>
          <Link href="/login">Sign in</Link>
          <Link href="/register">Create account</Link>
        </nav>
      </footer>
    </div>
  );
}
