import type { CSSProperties } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { isValidMethodologySelection } from "@/lib/methodology/catalog";

export const dynamic = "force-dynamic";

interface SetupStep {
  title: string;
  hint: string;
  href: string;
  /** Raw API/route links that should bypass client-side navigation. */
  external?: boolean;
  done: boolean;
}

const ROW: CSSProperties = {
  display: "flex",
  gap: 18,
  alignItems: "baseline",
  padding: "18px 0",
  borderBottom: "1px solid #e6e6e6",
};

export default async function OnboardingPage() {
  const user = await requireUser();

  const [company, repoCount, projectCount, requestCount, jira] = await Promise.all([
    db.company.findUnique({
      where: { id: user.companyId },
      select: {
        name: true,
        githubConnected: true,
        methodologyConfig: true,
        appBaseUrl: true,
        previewUrlTemplate: true,
        appTestEmail: true,
      },
    }),
    db.repo.count({ where: { companyId: user.companyId } }),
    db.project.count({ where: { companyId: user.companyId } }),
    db.request.count({ where: { companyId: user.companyId } }),
    db.jiraConnection.findUnique({
      where: { companyId: user.companyId },
      select: { id: true },
    }),
  ]);

  const githubConnected = Boolean(company?.githubConnected);
  const methodologyDone = isValidMethodologySelection(company?.methodologyConfig);
  const hasRepo = repoCount > 0 || projectCount > 0;
  const jiraConnected = Boolean(jira);
  const hasRuntime = Boolean(company?.appBaseUrl && company?.previewUrlTemplate);
  const hasRequest = requestCount > 0;

  const runtimeHint = hasRuntime
    ? company?.appTestEmail
      ? "Browser verification is configured."
      : "App URLs are set — add a test account so signed-in pages can be checked."
    : "Set the app URL and branch preview template so acceptance checks can run.";

  const steps: SetupStep[] = [
    {
      title: "Choose a methodology",
      hint: "Pick the analysis, delivery and quality practices MyLittleBA should follow.",
      href: "/settings#methodology",
      done: methodologyDone,
    },
    {
      title: "Connect GitHub",
      hint: "Let MyLittleBA read the repository and open pull requests.",
      href: githubConnected ? "/settings#github" : "/api/oauth/github/start",
      external: !githubConnected,
      done: githubConnected,
    },
    {
      title: "Add a repository",
      hint: "Choose the repo the pipeline may read and commit to.",
      href: "/settings#repos",
      done: hasRepo,
    },
    {
      title: "Connect Jira",
      hint: "File delivery tickets under your existing project.",
      href: "/integrations/jira",
      done: jiraConnected,
    },
    {
      title: "Configure browser verification",
      hint: runtimeHint,
      href: "/settings#runtime",
      done: hasRuntime,
    },
    {
      title: "File the first request",
      hint: "Start with one change. MyLittleBA interviews you until the brief is ready.",
      href: "/requests/new",
      done: hasRequest,
    },
  ];

  const done = steps.filter((step) => step.done).length;
  const firstName = user.name?.split(" ")[0] || "there";

  return (
    <div style={{ width: "min(680px, calc(100% - 48px))", margin: "0 auto", padding: "84px 0 120px" }}>
      <p
        style={{
          margin: 0,
          color: "#888888",
          fontSize: 9,
          fontWeight: 600,
          letterSpacing: "0.16em",
          textTransform: "uppercase",
        }}
      >
        Setup
      </p>
      <h1
        style={{
          margin: "18px 0 0",
          fontSize: "clamp(36px, 6vw, 56px)",
          fontWeight: 400,
          letterSpacing: "-0.06em",
          lineHeight: 0.95,
        }}
      >
        Welcome, {firstName}
      </h1>
      <p className="muted small" style={{ margin: "14px 0 0" }}>
        {done} of {steps.length} steps · {company?.name ?? "your workspace"}
      </p>

      <ol style={{ listStyle: "none", padding: 0, margin: "44px 0 0", borderTop: "1px solid #e6e6e6" }}>
        {steps.map((step, index) => {
          const label = (
            <span style={{ fontWeight: step.done ? 400 : 500, color: step.done ? "#888888" : "#0a0a0a" }}>
              {step.title}
            </span>
          );
          return (
            <li key={step.title} style={ROW}>
              <span
                style={{
                  width: 22,
                  flexShrink: 0,
                  color: "#999999",
                  fontSize: 9,
                  letterSpacing: "0.14em",
                }}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    display: "flex",
                    gap: 12,
                    alignItems: "baseline",
                    justifyContent: "space-between",
                  }}
                >
                  {step.external ? (
                    <a href={step.href}>{label}</a>
                  ) : (
                    <Link href={step.href}>{label}</Link>
                  )}
                  <span
                    className="badge"
                    style={step.done ? { borderColor: "#0a0a0a", color: "#0a0a0a" } : undefined}
                  >
                    {step.done ? "done" : "todo"}
                  </span>
                </div>
                <p className="muted small" style={{ margin: "6px 0 0" }}>
                  {step.hint}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      <p style={{ margin: "36px 0 0" }}>
        <Link href="/dashboard" className="link-button">
          Skip to workspace →
        </Link>
      </p>
    </div>
  );
}
