"use client";

import { useFormState, useFormStatus } from "react-dom";
import {
  METHODOLOGY_GROUPS,
  resolveMethodology,
  stageLabel,
  type MethodologySelection,
} from "@/lib/methodology/catalog";
import {
  saveMethodologySettings,
  type CompanyFormState,
} from "@/app/actions/company";

function SubmitButton({ disabled }: { disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending || disabled}>
      {pending ? "Saving…" : "Save methodology"}
    </button>
  );
}

export function MethodologyForm({
  selection,
  canManage,
}: {
  selection: MethodologySelection;
  canManage: boolean;
}) {
  const [state, action] = useFormState<CompanyFormState, FormData>(
    saveMethodologySettings,
    undefined
  );
  const resolved = resolveMethodology(selection);

  return (
    <form action={action} className="panel" id="methodology">
      <div className="panel-head">
        <div>
          <h2>BA methodology</h2>
          <p className="muted small">
            Choose the standards MyLittleBA should enforce. This changes the questions,
            artefacts, gates, terminology and evidence for new requests.
          </p>
        </div>
        <span className={`badge ${resolved.tier === "premium" ? "role" : "ok"}`}>
          {resolved.tier === "premium" ? "Premium stack" : "Core stack"}
        </span>
      </div>
      <div className="panel-body stack">
        {!canManage && (
          <div className="notice">
            Only owners and admins can change the methodology. The current stack is
            shown below.
          </div>
        )}

        <div className="grid cols-2">
          {METHODOLOGY_GROUPS.map((group) => (
            <label className="field" key={group.category}>
              <span>{group.label}</span>
              <select
                name={group.category}
                defaultValue={selection[group.category]}
                disabled={!canManage}
              >
                {group.profiles.map((profile) => (
                  <option key={profile.key} value={profile.key}>
                    {profile.name}
                    {profile.tier === "premium" ? " — premium" : ""}
                  </option>
                ))}
              </select>
              <span className="muted small">
                {group.profiles.find((profile) => profile.key === selection[group.category])
                  ?.summary ?? ""}
              </span>
            </label>
          ))}
        </div>

        <div className="stack" style={{ gap: 8 }}>
          <div>
            <h3 style={{ margin: 0 }}>Resolved blueprint</h3>
            <p className="muted small" style={{ marginTop: 4 }}>
              {resolved.label}
            </p>
          </div>

          <details>
            <summary className="small" style={{ cursor: "pointer" }}>
              Required artefacts ({resolved.artifacts.length})
            </summary>
            <ul className="small muted">
              {resolved.artifacts.map((artifact) => (
                <li key={artifact.key}>
                  {artifact.label} · {stageLabel(artifact.stage)}
                </li>
              ))}
            </ul>
          </details>

          <details>
            <summary className="small" style={{ cursor: "pointer" }}>
              Gates ({resolved.gates.length})
            </summary>
            <ul className="small muted">
              {resolved.gates.map((gate) => (
                <li key={gate.key}>
                  {gate.label} · {gate.approver} · {stageLabel(gate.stage)}
                </li>
              ))}
            </ul>
          </details>

          <details>
            <summary className="small" style={{ cursor: "pointer" }}>
              Quality checks ({resolved.qualityChecks.length})
            </summary>
            <ul className="small muted">
              {resolved.qualityChecks.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
          </details>
        </div>

        {state?.error && <p className="error-text">{state.error}</p>}
        {state?.warning && <div className="notice">{state.warning}</div>}
        {state?.ok && <p className="ok-text">{state.ok}</p>}

        {canManage && (
          <div>
            <SubmitButton />
          </div>
        )}
      </div>
    </form>
  );
}
