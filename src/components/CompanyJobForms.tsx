"use client";

import { useFormState, useFormStatus } from "react-dom";
import {
  enqueueCompanyJobAction,
  type CompanyJobState,
} from "@/app/actions/projects";

function SubmitButton({
  label,
  pendingLabel,
  disabled,
}: {
  label: string;
  pendingLabel: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button className="btn secondary" type="submit" disabled={pending || disabled}>
      {pending ? pendingLabel : label}
    </button>
  );
}

export function CompanyJobButton({
  kind,
  label,
  pendingLabel,
  disabled,
  hint,
}: {
  kind: "seed_requirements" | "extract_design";
  label: string;
  pendingLabel: string;
  disabled?: boolean;
  hint?: string;
}) {
  const [state, action] = useFormState<CompanyJobState, FormData>(
    enqueueCompanyJobAction,
    undefined
  );

  return (
    <form action={action} style={{ display: "grid", gap: 6 }}>
      <input type="hidden" name="kind" value={kind} />
      <SubmitButton label={label} pendingLabel={pendingLabel} disabled={disabled} />
      {hint && !state?.error && !state?.ok && (
        <p className="small muted" style={{ margin: 0 }}>
          {hint}
        </p>
      )}
      {state?.error && <p className="error-text">{state.error}</p>}
      {state?.ok && <p className="ok-text">{state.ok}</p>}
    </form>
  );
}
