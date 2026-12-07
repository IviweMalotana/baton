"use client";

import Link from "next/link";
import { useFormState, useFormStatus } from "react-dom";
import { verifyMfaLogin } from "@/app/actions/security";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending}>
      {pending ? "Checking…" : "Continue"}
    </button>
  );
}

export function MfaForm({ next = "/dashboard" }: { next?: string }) {
  const [state, action] = useFormState(verifyMfaLogin, undefined);

  return (
    <>
      <div className="auth-heading">
        <h1>Two-factor code</h1>
        <p>Enter the 6-digit code from your authenticator, or a recovery code.</p>
      </div>
      <div className="auth-card">
        <form action={action}>
          <input type="hidden" name="next" value={next} />
          <label htmlFor="code">Code</label>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            autoFocus
            required
          />
          {state?.error && <div className="error" style={{ marginTop: 14 }}>{state.error}</div>}
          <Submit />
        </form>
        <p className="auth-switch">
          <Link href="/login">Back to sign in</Link>
        </p>
      </div>
    </>
  );
}
