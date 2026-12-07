"use client";

import { useFormState, useFormStatus } from "react-dom";
import { login, type ActionState } from "@/app/actions/auth";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending}>
      {pending ? "Signing in..." : "Sign in"}
    </button>
  );
}

export function ConsoleLoginForm() {
  const [state, action] = useFormState<ActionState, FormData>(login, undefined);

  return (
    <form action={action}>
      <input type="hidden" name="next" value="/console" />

      <label htmlFor="email">Work email</label>
      <input
        id="email"
        name="email"
        type="email"
        placeholder="you@company.com"
        autoComplete="email"
        required
      />

      <label htmlFor="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />

      {state?.error && (
        <div className="error" style={{ marginTop: 14 }}>
          {state.error}
        </div>
      )}
      <Submit />
    </form>
  );
}
