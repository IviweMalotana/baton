import {
  redraftFailedDeliveryTasks,
  requestDeliveryTaskChanges,
  startDeliveryBuild,
  validateAllDeliveryTasks,
  validateDeliveryTask,
} from "@/app/actions/delivery-team";
import { TEAM_TASK_SPECS } from "@/lib/agents/deliveryTeam";

/** The specialist roles in the order a sprint picks them up. */
export const DELIVERY_TEAM_ROLES = [
  "ux",
  "copy",
  "frontend",
  "backend",
  "devops",
  "qa",
  "release",
  "docs",
] as const;

export const DELIVERY_ROLE_LABELS: Record<string, string> = {
  product: "Product owner",
  ux: "UX designer",
  copy: "Copywriter",
  frontend: "Frontend engineer",
  backend: "Backend engineer",
  devops: "DevOps engineer",
  qa: "QA tester",
  release: "Release notes drafter",
  docs: "Help articles drafter",
};

export interface DeliveryTaskView {
  id: string;
  key: string;
  role: string;
  title: string;
  brief: string;
  output: string;
  status: string;
  sortOrder: number;
  dependsOn: string[];
  validationNote: string | null;
  model: string | null;
  validatedAt: string | null;
}

function roleLabel(role: string): string {
  return DELIVERY_ROLE_LABELS[role] ?? role;
}

function specTitle(key: string): string {
  return TEAM_TASK_SPECS.find((spec) => spec.key === key)?.title ?? key;
}

function statusBadge(status: string): string {
  if (status === "validated") return "status";
  if (status === "changes") return "bug";
  return "role";
}

function statusLabel(status: string): string {
  if (status === "validated") return "Validated";
  if (status === "changes") return "Changes requested";
  if (status === "drafted") return "Drafted";
  return status;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * The BA delivery-team review: every specialist task, its dependencies, the
 * validation gate and the Start build control. Server component — the forms
 * post to the delivery-team server actions.
 */
export function DeliveryTeamPanel({
  requestId,
  status,
  tasks,
  productDecision,
  canValidate,
  teamValidatedAt,
}: {
  requestId: string;
  status: string;
  tasks: DeliveryTaskView[];
  productDecision: { decision: string; validatedAt: string | null } | null;
  canValidate: boolean;
  teamValidatedAt: string | null;
}) {
  const ordered = [...tasks].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key)
  );
  const byKey = new Map(
    tasks.filter((task) => task.key).map((task) => [task.key, task])
  );

  const total = Math.max(TEAM_TASK_SPECS.length, tasks.length);
  const validatedCount = tasks.filter((task) => task.status === "validated").length;
  const allValidated = TEAM_TASK_SPECS.every(
    (spec) => byKey.get(spec.key)?.status === "validated"
  );
  const fallbackCount = tasks.filter(
    (task) => task.model === "fallback" && task.status !== "validated"
  ).length;

  const blockersFor = (task: DeliveryTaskView): string[] =>
    task.dependsOn
      .filter((key) => byKey.get(key)?.status !== "validated")
      .map(specTitle);

  const decision = productDecision?.decision ?? null;
  const decisionValidated = Boolean(productDecision?.validatedAt);
  const ready = allValidated && decision === "NOW" && decisionValidated;

  const blockers: string[] = [];
  if (tasks.length === 0) {
    blockers.push("No specialist handoffs have been drafted yet.");
  } else {
    const missing = TEAM_TASK_SPECS.filter((spec) => !byKey.has(spec.key));
    if (missing.length > 0) {
      blockers.push(
        `Waiting on ${missing.length} undrafted task(s): ${missing
          .map((spec) => spec.title)
          .join(", ")}.`
      );
    }
    const pending = ordered.filter((task) => task.status !== "validated");
    if (pending.length > 0) {
      blockers.push(
        `${pending.length} handoff${pending.length === 1 ? "" : "s"} still ${
          pending.length === 1 ? "needs" : "need"
        } the BA's validation.`
      );
    }
  }
  if (!productDecision) {
    blockers.push("The product owner has not recorded a decision yet.");
  } else if (!decisionValidated) {
    blockers.push("The product owner decision has not been validated by the BA.");
  } else if (decision !== "NOW") {
    blockers.push(`The product decision is ${decision}, not NOW.`);
  }

  const emptyCopy =
    status === "TEAM_PLANNING"
      ? "The specialists are drafting their handoffs now…"
      : "No specialist handoffs have been drafted for this request yet.";

  return (
    <div className="card">
      <div className="row">
        <h3 style={{ margin: 0 }}>Delivery team</h3>
        <div className="spacer" />
        <span className="badge role">
          {validatedCount}/{total} validated
        </span>
      </div>
      <p className="small muted" style={{ marginTop: 4 }}>
        UX, copy, engineering, DevOps, QA, release and docs own specialist tasks
        with explicit dependencies. A task can only be validated after the work
        it depends on, and the spec is released to development only when every task is validated and
        the product decision is a validated NOW.
      </p>
      {teamValidatedAt && (
        <p className="small muted" style={{ marginTop: 0 }}>
          Team validated {formatDate(teamValidatedAt)}.
        </p>
      )}

      {ordered.length === 0 ? (
        <p className="small muted" style={{ marginBottom: 0 }}>
          {emptyCopy}
        </p>
      ) : (
        <ul className="knowledge-list">
          {ordered.map((task) => {
            const dependencies = task.dependsOn;
            const blocking = blockersFor(task);
            return (
              <li key={task.id}>
                <div className="knowledge-title">
                  <span className="badge role">{roleLabel(task.role)}</span>
                  <span>{task.title}</span>
                  <span className={`badge ${statusBadge(task.status)}`}>
                    {statusLabel(task.status)}
                  </span>
                </div>

                {dependencies.length > 0 && (
                  <p className="small muted" style={{ marginBottom: 4 }}>
                    Depends on {dependencies.map(specTitle).join(", ")}
                    {task.status === "validated"
                      ? ""
                      : blocking.length > 0
                        ? ` — waiting on ${blocking.join(", ")}`
                        : " — satisfied"}
                  </p>
                )}

                {task.brief && (
                  <details style={{ marginBottom: 4 }}>
                    <summary className="small" style={{ cursor: "pointer" }}>
                      Assignment brief
                    </summary>
                    <pre>{task.brief}</pre>
                  </details>
                )}

                {task.output && (
                  <details style={{ marginBottom: 6 }}>
                    <summary className="small" style={{ cursor: "pointer" }}>
                      Draft output
                      {task.model ? (
                        <span className="muted"> · {task.model}</span>
                      ) : null}
                    </summary>
                    <pre>{task.output}</pre>
                  </details>
                )}

                {task.validatedAt && (
                  <p className="small muted" style={{ marginBottom: 4 }}>
                    Validated {formatDate(task.validatedAt)}.
                  </p>
                )}

                {task.validationNote && (
                  <p className="small" style={{ marginBottom: 4 }}>
                    <strong>BA note:</strong> {task.validationNote}
                  </p>
                )}

                {canValidate && task.status !== "validated" && (
                  <div
                    className="row"
                    style={{ gap: 8, flexWrap: "wrap", marginTop: 6 }}
                  >
                    {blocking.length === 0 ? (
                      <form
                        action={validateDeliveryTask}
                        className="row"
                        style={{ gap: 6, flexWrap: "wrap" }}
                      >
                        <input type="hidden" name="taskId" value={task.id} />
                        <input
                          className="form-input"
                          name="note"
                          placeholder="Optional note"
                          aria-label={`Validation note for ${task.title}`}
                          style={{ maxWidth: 200 }}
                        />
                        <button className="btn success small" type="submit">
                          Validate
                        </button>
                      </form>
                    ) : (
                      <span className="small muted">
                        Validate becomes available once {blocking.join(", ")}{" "}
                        {blocking.length === 1 ? "is" : "are"} validated.
                      </span>
                    )}
                    <form
                      action={requestDeliveryTaskChanges}
                      className="row"
                      style={{ gap: 6, flexWrap: "wrap" }}
                    >
                      <input type="hidden" name="taskId" value={task.id} />
                      <input
                        className="form-input"
                        name="note"
                        placeholder="What needs changing"
                        aria-label={`Change request for ${task.title}`}
                        required
                        style={{ maxWidth: 240 }}
                      />
                      <button className="btn danger small" type="submit">
                        Request changes
                      </button>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canValidate && ordered.length > 0 && !allValidated && (
        <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          <form action={validateAllDeliveryTasks}>
            <input type="hidden" name="requestId" value={requestId} />
            <button className="btn secondary small" type="submit">
              Validate all ready handoffs
            </button>
          </form>
          {fallbackCount > 0 && (
            <form action={redraftFailedDeliveryTasks}>
              <input type="hidden" name="requestId" value={requestId} />
              <button className="btn secondary small" type="submit">
                Re-draft failed agents ({fallbackCount})
              </button>
            </form>
          )}
        </div>
      )}

      {!canValidate && ordered.length > 0 && !allValidated && (
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Your role can review the handoffs but cannot validate them.
        </p>
      )}

      {ready ? (
        <div
          className="notice"
          style={{ marginTop: 12, borderLeftColor: "var(--success)" }}
        >
          <p className="small" style={{ marginTop: 0 }}>
            Every specialist handoff is validated and the product decision is a
            validated NOW. Marking it ready produces the development spec only —
            no code is written.
          </p>
          {canValidate ? (
            teamValidatedAt ? (
              <p className="small" style={{ marginBottom: 0 }}>
                Marked ready for development on {formatDate(teamValidatedAt)}.
              </p>
            ) : (
              <form action={startDeliveryBuild}>
                <input type="hidden" name="requestId" value={requestId} />
                <button className="btn success" type="submit">
                  Mark ready for development
                </button>
              </form>
            )
          ) : (
            <p className="small muted" style={{ marginBottom: 0 }}>
              Your role can see this is ready, but a delivery role must start
              the build.
            </p>
          )}
        </div>
      ) : (
        <div className="notice" style={{ marginTop: 12 }}>
          <p className="small" style={{ marginTop: 0, marginBottom: 4 }}>
            Development-ready is blocked until the team is validated.
          </p>
          {blockers.length > 0 && (
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
              {blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
