import { cookies } from "next/headers";
import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { totpUri } from "@/lib/totp";
import {
  confirmMfaSetup,
  disableMfa,
  revokeAllSessions,
  startMfaSetup,
  updatePassword,
} from "@/app/actions/security";

export const dynamic = "force-dynamic";

const RECOVERY_COOKIE = "MyLittleBA_mfa_recovery";

export default async function SecurityPage(
  props: {
    searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { mfaSecretCipher: true, mfaEnabledAt: true },
  });

  const setupSecret =
    dbUser?.mfaSecretCipher && !dbUser.mfaEnabledAt
      ? decryptSecret(dbUser.mfaSecretCipher)
      : null;

  let recoveryCodes: string[] = [];
  const rawCodes = (await cookies()).get(RECOVERY_COOKIE)?.value;
  if (rawCodes) {
    try {
      const parsed = JSON.parse(rawCodes);
      if (Array.isArray(parsed)) recoveryCodes = parsed.map(String);
    } catch {
      recoveryCodes = [];
    }
  }

  const message =
    typeof searchParams?.password === "string"
      ? searchParams.password === "updated"
        ? "Password updated. Other devices were signed out."
        : searchParams.password === "breached"
          ? "Password not changed: that password appears in a known data breach. Choose a different one."
          : "Password not changed: check the current password and use 10+ characters."
      : typeof searchParams?.mfa === "string"
        ? ((
            {
              setup: "Scan the secret, then confirm one code.",
              enabled: "Two-factor authentication is on. Save your recovery codes.",
              disabled: "Two-factor authentication is off.",
              invalid: "That code was not valid. Try the next one.",
              missing: "Start the setup again.",
              already: "Two-factor is already on.",
              bad_password: "Password was incorrect.",
            } as Record<string, string>
          )[searchParams.mfa] ?? "")
        : "";

  return (
    <div className="page">
      <div className="small muted" style={{ marginBottom: 18 }}>
        <Link href="/settings">← Settings</Link>
      </div>

      <header className="page-head">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Security</h1>
          <p className="lede">Password, two-factor and active sessions.</p>
        </div>
      </header>

      {message && <p className="small">{message}</p>}

      <section className="panel">
        <div className="panel-head">
          <h2>Password</h2>
        </div>
        <div className="panel-body stack">
          <form action={updatePassword} className="stack">
            <label className="small" htmlFor="currentPassword">
              Current password
            </label>
            <input
              className="form-input"
              id="currentPassword"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
            <label className="small" htmlFor="newPassword">
              New password (10+ characters)
            </label>
            <input
              className="form-input"
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
            <label className="small" htmlFor="confirmPassword">
              Confirm new password
            </label>
            <input
              className="form-input"
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
            <div>
              <button className="btn small" type="submit">
                Update password
              </button>
            </div>
          </form>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <h2>Two-factor authentication</h2>
          <span className={`badge ${dbUser?.mfaEnabledAt ? "ok" : ""}`}>
            {dbUser?.mfaEnabledAt ? "On" : "Off"}
          </span>
        </div>
        <div className="panel-body stack">
          <p className="small muted">
            A 6-digit code from an authenticator app is required after your
            password. Recovery codes work once each if you lose the device.
          </p>

          {recoveryCodes.length > 0 && (
            <div className="notice">
              <p className="small" style={{ marginTop: 0 }}>
                Save these recovery codes now — they are shown once:
              </p>
              <ul className="mono small">
                {recoveryCodes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
            </div>
          )}

          {dbUser?.mfaEnabledAt ? (
            <form action={disableMfa} className="stack">
              <label className="small" htmlFor="mfa-password">
                Confirm your password to turn it off
              </label>
              <input
                className="form-input"
                id="mfa-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
              <div>
                <button className="btn danger small" type="submit">
                  Turn off two-factor
                </button>
              </div>
            </form>
          ) : setupSecret ? (
            <div className="stack">
              <p className="small">
                Add this secret to your authenticator (manual entry), then enter
                the current code.
              </p>
              <p className="mono small" style={{ wordBreak: "break-all" }}>
                {setupSecret}
              </p>
              <p className="small muted" style={{ wordBreak: "break-all" }}>
                {totpUri(setupSecret, user.email)}
              </p>
              <form action={confirmMfaSetup} className="stack">
                <label className="small" htmlFor="mfa-code">
                  6-digit code
                </label>
                <input
                  className="form-input"
                  id="mfa-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  required
                />
                <div>
                  <button className="btn success small" type="submit">
                    Confirm and enable
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <form action={startMfaSetup}>
              <button className="btn small" type="submit">
                Set up two-factor
              </button>
            </form>
          )}
        </div>
      </section>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <h2>Sessions</h2>
        </div>
        <div className="panel-body stack">
          <p className="small muted">
            Sessions last 7 days. Signing out everywhere invalidates every issued
            cookie immediately, including on other devices.
          </p>
          <form action={revokeAllSessions}>
            <button className="btn secondary small" type="submit">
              Sign out everywhere
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
