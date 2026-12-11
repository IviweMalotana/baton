"use client";

import { useEffect, useState } from "react";

type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";

interface BaselineStep {
  key: string;
  label: string;
  status: StepStatus;
  message?: string;
}

interface BaselineRun {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  repoFullName: string;
  currentStep: string | null;
  progress: number;
  steps: BaselineStep[];
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

interface BaselineProfile {
  projectId: string | null;
  repoFullName: string;
  jiraProjectKey: string | null;
  summary: string;
  updatedAt: string;
  design: { count: number; components: string[] };
  figma: {
    connected: boolean;
    fileName: string | null;
    components: number;
    styles: number;
    screens: number;
    prototypeUrl: string | null;
  };
  requirements: { found: number; scenarios: number };
  jira: {
    project: { key: string; name: string } | null;
    examples: number;
    issueTypes: string[];
    statuses: string[];
    summaryStyle: {
      medianWords?: number;
      startsWithVerb?: number;
      usesAsA?: number;
      examples?: string[];
    } | null;
    descriptionStyle: {
      usesHeadings?: number;
      usesAcceptanceCriteria?: number;
      usesGherkin?: number;
      sections?: string[];
    } | null;
  };
  map: { routes: number; screens: number; apis: number; entities: number };
}

interface Payload {
  run: BaselineRun | null;
  profile: BaselineProfile | null;
}

const ICON: Record<StepStatus, string> = {
  pending: "○",
  running: "◐",
  done: "✓",
  failed: "✕",
  skipped: "–",
};

const COLOUR: Record<StepStatus, string> = {
  pending: "#b3b3b3",
  running: "#0a0a0a",
  done: "#2f6b3a",
  failed: "#a51c30",
  skipped: "#8a8a8a",
};

/**
 * Live progress for the repository/project baseline.
 *
 * Polls the authenticated status endpoint so a multi-minute run is visible
 * without a manual refresh. The run lives in the database, so leaving the page
 * does not stop it.
 */
export function BaselineProgress() {
  const [data, setData] = useState<Payload | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/baseline/status", { cache: "no-store" });
        if (!response.ok) return;
        const next = (await response.json()) as Payload;
        if (!cancelled) setData(next);
      } catch {
        // A transient poll failure must not blank the panel.
      }
    };
    load();
    const timer = setInterval(load, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (!data) {
    return (
      <p className="small muted" style={{ margin: 0 }}>
        Checking the baseline…
      </p>
    );
  }

  const { run, profile } = data;
  if (!run) {
    return (
      <p className="small muted" style={{ margin: 0 }}>
        No baseline yet. Run it once after connecting the repository so MyLittleBA
        learns the code, design system, requirements and Jira language before
        the first request.
      </p>
    );
  }

  const settled = run.steps.filter(
    (step) => step.status === "done" || step.status === "failed" || step.status === "skipped"
  ).length;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 16,
        }}
      >
        <p className="small" style={{ margin: 0 }}>
          {run.repoFullName || "repository"} · {settled}/{run.steps.length} steps
        </p>
        <span className="small muted">
          {run.status === "running" || run.status === "queued"
            ? "Running"
            : run.status === "done"
              ? "Complete"
              : "Needs attention"}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={run.progress}
        style={{
          height: 4,
          background: "#ededed",
          margin: "8px 0 16px",
        }}
      >
        <div
          style={{
            height: 4,
            width: `${Math.max(2, run.progress)}%`,
            background: run.status === "failed" ? "#a51c30" : "#0a0a0a",
            transition: "width 400ms ease",
          }}
        />
      </div>

      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {run.steps.map((step) => (
          <li
            key={step.key}
            style={{
              display: "grid",
              gridTemplateColumns: "18px 1fr",
              gap: 10,
              padding: "6px 0",
              borderBottom: "1px solid #f0f0f0",
            }}
          >
            <span
              aria-hidden
              style={{ color: COLOUR[step.status], fontSize: 12, lineHeight: "18px" }}
            >
              {ICON[step.status]}
            </span>
            <span>
              <span className="small">{step.label}</span>
              {step.message && (
                <span className="small muted" style={{ display: "block" }}>
                  {step.message}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>

      {(run.status === "running" || run.status === "queued") && (
        <p className="small muted" style={{ marginTop: 12 }}>
          This can take a few minutes. You can leave this page — the run
          continues and the result is saved.
        </p>
      )}

      {run.status === "failed" && run.error && (
        <p className="notice small" style={{ marginTop: 12 }}>
          {run.error}
        </p>
      )}

      {profile && run.status === "done" && (
        <div style={{ marginTop: 14 }}>
          <p className="small" style={{ margin: 0 }}>
            <strong>Learned:</strong> {profile.design.count} code component
            {profile.design.count === 1 ? "" : "s"} ·{" "}
            {profile.figma.connected
              ? `${profile.figma.components} Figma components, ${profile.figma.styles} styles, ${profile.figma.screens} screens`
              : "Figma not connected"}{" "}
            · {profile.requirements.found} requirement
            {profile.requirements.found === 1 ? "" : "s"} ·{" "}
            {profile.map.routes} routes · {profile.map.apis} APIs ·{" "}
            {profile.map.entities} entities
            {profile.jira.project
              ? ` · Jira ${profile.jira.project.key} (${profile.jira.examples} examples)`
              : " · Jira not connected"}
            .
          </p>
          {profile.jira.project && (
            <div style={{ marginTop: 8 }}>
              <p className="small" style={{ margin: 0 }}>
                <strong>Jira language — {profile.jira.project.key}:</strong>{" "}
                {profile.jira.issueTypes.length > 0
                  ? profile.jira.issueTypes.slice(0, 6).join(", ")
                  : "no issue types read"}{" "}
                · {profile.jira.examples} example
                {profile.jira.examples === 1 ? "" : "s"} read
              </p>
              {profile.jira.summaryStyle && profile.jira.summaryStyle.examples?.length ? (
                <p className="small muted" style={{ margin: "6px 0 0" }}>
                  Summary style: median{" "}
                  {profile.jira.summaryStyle.medianWords ?? 0} words ·{" "}
                  {profile.jira.summaryStyle.startsWithVerb ?? 0} start with a verb
                  · {profile.jira.summaryStyle.usesAsA ?? 0} use &quot;As a…&quot;.
                  Examples: {profile.jira.summaryStyle.examples.slice(0, 3).join(" | ")}.
                </p>
              ) : null}
              {profile.jira.descriptionStyle ? (
                <p className="small muted" style={{ margin: "6px 0 0" }}>
                  Description style:{" "}
                  {profile.jira.descriptionStyle.usesHeadings ?? 0} use headings ·{" "}
                  {profile.jira.descriptionStyle.usesAcceptanceCriteria ?? 0} use
                  acceptance criteria ·{" "}
                  {profile.jira.descriptionStyle.usesGherkin ?? 0} use
                  Given/When/Then
                  {profile.jira.descriptionStyle.sections?.length
                    ? ` · sections: ${profile.jira.descriptionStyle.sections.join(", ")}`
                    : ""}
                  .
                </p>
              ) : null}
            </div>
          )}
          {profile.figma.prototypeUrl && (
            <p className="small" style={{ marginTop: 6 }}>
              <a href={profile.figma.prototypeUrl} target="_blank" rel="noreferrer">
                Open the recorded prototype
              </a>
            </p>
          )}
          {profile.summary && (
            <p className="small muted" style={{ marginTop: 6 }}>
              {profile.summary}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
