"use client";

import { useEffect, useState } from "react";

/** Shape returned by GET /api/requests/[id]/agent-runs. */
export interface AgentRunView {
  role: string;
  status: string;
  step: string;
  model: string | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  product: "Product owner",
  ba: "Business analyst",
  ux: "UX designer",
  copy: "Copywriter",
  frontend: "Frontend engineer",
  backend: "Backend engineer",
  devops: "DevOps engineer",
  qa: "QA tester",
  release: "Release notes drafter",
  docs: "Help articles drafter",
  impact: "Impact analyst",
  questions: "Discovery agent",
};

function roleLabel(role: string): string {
  return (
    ROLE_LABELS[role] ??
    (role ? role.charAt(0).toUpperCase() + role.slice(1) : "Agent")
  );
}

/** "Drafting the flow" -> "drafting the flow" after "is". */
function lowerFirst(text: string): string {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** Short, human duration such as "12s", "3m 04s" or "1h 12m". */
function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function parseTime(value: string | null): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function statusBadge(status: string): string {
  if (status === "error") return "bug";
  if (status === "done") return "status";
  return "role";
}

/**
 * Live "who is working now?" strip for the delivery team. Polls every two
 * seconds while mounted and stops as soon as it unmounts. Renders nothing when
 * the request has no agent runs yet.
 */
export function AgentActivity({
  requestId,
  initialRuns = [],
}: {
  requestId: string;
  initialRuns?: AgentRunView[];
}) {
  const [runs, setRuns] = useState<AgentRunView[]>(initialRuns);
  const [now, setNow] = useState<number | null>(null);

  // Only read the clock on the client so the server and client markup match.
  useEffect(() => {
    setNow(Date.now());
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loading = false;
    let controller: AbortController | null = null;

    async function load(): Promise<void> {
      if (loading) return;
      loading = true;
      const current = new AbortController();
      controller = current;
      try {
        const res = await fetch(`/api/requests/${requestId}/agent-runs`, {
          cache: "no-store",
          signal: current.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { runs?: AgentRunView[] };
        if (!cancelled && Array.isArray(data.runs)) setRuns(data.runs);
      } catch {
        // Aborts and transient network errors keep the last snapshot on screen.
      } finally {
        loading = false;
      }
    }

    void load();
    const poll = setInterval(() => void load(), 2000);
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => {
      cancelled = true;
      controller?.abort();
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [requestId]);

  if (runs.length === 0) return null;

  const running = runs.find((run) => run.status === "running") ?? null;
  const recent = runs.filter((run) => run.status !== "running").slice(0, 4);

  return (
    <section
      aria-label="Live agent activity"
      style={{
        marginTop: 12,
        paddingTop: 12,
        borderTop: "1px solid var(--border)",
      }}
    >
      <div className="small muted" style={{ marginBottom: 6 }}>
        Live agent activity
      </div>

      {running ? (
        <div
          className="row"
          style={{
            gap: 8,
            alignItems: "baseline",
            borderLeft: "3px solid var(--accent)",
            paddingLeft: 10,
          }}
        >
          <span className="badge role">working</span>
          <span className="small">
            <strong>{roleLabel(running.role)}</strong>{" "}
            {running.step ? `is ${lowerFirst(running.step)}…` : "is working…"}
          </span>
          {now !== null && (() => {
            const started = parseTime(running.startedAt);
            return started !== null ? (
              <span className="small muted">
                · {formatDuration(now - started)} elapsed
              </span>
            ) : null;
          })()}
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          No agent is running right now.
        </p>
      )}

      {recent.length > 0 && (
        <ul className="knowledge-list" style={{ marginTop: 8 }}>
          {recent.map((run, index) => {
            const started = parseTime(run.startedAt);
            const finished = parseTime(run.finishedAt);
            const duration =
              started !== null && finished !== null
                ? formatDuration(finished - started)
                : null;
            return (
              <li key={`${run.role}-${run.startedAt}-${index}`}>
                <div className="knowledge-title">
                  <span className={`badge ${statusBadge(run.status)}`}>
                    {run.status}
                  </span>
                  {roleLabel(run.role)}
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {run.step || "Finished"}
                  {duration ? ` · ${duration}` : ""}
                  {run.error ? ` — ${run.error}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
