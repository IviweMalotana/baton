import {
  requestDeliveryTaskChanges,
  startDeliveryBuild,
  validateAllDeliveryTasks,
  validateDeliveryTask,
} from "@/app/actions/delivery-team";

/** The eight specialist handoffs in the order a sprint picks them up. */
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
  role: string;
  title: string;
  brief: string;
  output: string;
  status: string;
  validationNote: string | null;
  model: string | null;
  validatedAt: string | null;
}

function roleLabel(role: string): string {
  return DELIVERY_ROLE_LABELS[role] ?? role;
}

function roleOrder(role: string): number {
  const index = (DELIVERY_TEAM_ROLES as readonly string[]).indexOf(role);
  return index === -1 ? DELIVERY_TEAM_ROLES.length : index;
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
 * The BA delivery-team review: every specialist's draft, the validation gate
 * and the Start build control. Server component — the forms post to the
 * delivery-team server actions.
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
    (a, b) => roleOrder(a.role) - roleOrder(b.role)
  );

  const validatedRoles = new Set(
    tasks.filter((task) => task.status === "validated").map((task) => task.role)
  );
  const validatedCount = Math.min(
    validatedRoles.size,
    DELIVERY_TEAM_ROLES.length
  );
  const allValidated = DELIVERY_TEAM_ROLES.every((role) =>
    validatedRoles.has(role)
  );

  const decision = productDecision?.decision ?? null;
  const decisionValidated = Boolean(productDecision?.validatedAt);
  const ready = allValidated && decision === "NOW" && decisionValidated;

  const blockers: string[] = [];
  if (tasks.length === 0) {
    blockers.push("No specialist handoffs have been drafted yet.");
  } else {
    const missing = DELIVERY_TEAM_ROLES.filter(
      (role) => !tasks.some((task) => task.role === role)
    );
    if (missing.length > 0) {
      blockers.push(
        `Waiting on ${missing.map((role) => roleLabel(role)).join(", ")}.`
      );
    }
    const pending = ordered.filter((task) => task.status !== "validated");
    if (pending.length > 0) {
      blockers.push(
        `${pending.length} handoff${pending.length === 1 ? "" : "s"} still ${
          pending.length === 1 ? "needs" : "need"
        } the BA's validation (${pending
          .map((task) => roleLabel(task.role))
          .join(", ")}).`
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
          {validatedCount}/{DELIVERY_TEAM_ROLES.length} validated
        </span>
      </div>
      <p className="small muted" style={{ marginTop: 4 }}>
        UX, copy, engineering, DevOps, QA, release and docs draft their slice of
        the sprint. The build starts only after the BA validates every handoff
        and the product decision is a validated NOW.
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
          {ordered.map((task) => (
            <li key={task.id}>
              <div className="knowledge-title">
                <span className="badge role">{roleLabel(task.role)}</span>
                <span>{task.title}</span>
                <span className={`badge ${statusBadge(task.status)}`}>
                  {statusLabel(task.status)}
                </span>
              </div>

              {task.brief && (
                <p className="small muted" style={{ marginBottom: 4 }}>
                  {task.brief}
                </p>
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
                      aria-label={`Validation note for ${roleLabel(task.role)}`}
                      style={{ maxWidth: 200 }}
                    />
                    <button className="btn success small" type="submit">
                      Validate
                    </button>
                  </form>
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
                      aria-label={`Change request for ${roleLabel(task.role)}`}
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
          ))}
        </ul>
      )}

      {canValidate && ordered.length > 0 && !allValidated && (
        <form action={validateAllDeliveryTasks} style={{ marginTop: 10 }}>
          <input type="hidden" name="requestId" value={requestId} />
          <button className="btn secondary small" type="submit">
            Validate all handoffs
          </button>
        </form>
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
            validated NOW.
          </p>
          {canValidate ? (
            <form action={startDeliveryBuild}>
              <input type="hidden" name="requestId" value={requestId} />
              <button className="btn success" type="submit">
                Start build
              </button>
            </form>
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
            The build is blocked until the team is validated.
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
