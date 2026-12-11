import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AuthBrand } from "@/components/RegisterForm";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { totpUri } from "@/lib/totp";
import {
  confirmConsoleMfa,
  finishConsoleMfa,
  startConsoleMfa,
} from "@/app/console/mfa-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "Set up two-factor" } };

function recoveryCodes(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export default async function ConsoleMfaSetupPage(
  props: {
    searchParams: Promise<{ done?: string; error?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!user.isPlatformAdmin) notFound();

  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { mfaSecretCipher: true, mfaEnabledAt: true },
  });
  if (!dbUser) notFound();

  if (dbUser.mfaEnabledAt) {
    if (searchParams.done) {
      const codes = recoveryCodes(
        (await cookies()).get("mylittleba_console_mfa_recovery")?.value
      );
      return (
        <div className="auth-page">
          <div className="auth-panel">
            <AuthBrand />
            <div className="auth-heading">
              <h1>Two-factor is on</h1>
              <p>Save these recovery codes. Each works once.</p>
            </div>
            <div className="auth-card">
              {codes.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {codes.map((code) => (
                    <li key={code} className="small" style={{ fontFamily: "monospace" }}>
                      {code}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="small muted">
                  Recovery codes were already shown. You can generate new ones
                  from Security settings.
                </p>
              )}
              <form action={finishConsoleMfa}>
                <button className="btn" type="submit">
                  I saved them — continue
                </button>
              </form>
            </div>
          </div>
        </div>
      );
    }
    redirect("/console");
  }

  const secret = dbUser.mfaSecretCipher
    ? decryptSecret(dbUser.mfaSecretCipher)
    : null;

  return (
    <div className="auth-page">
      <div className="auth-panel">
        <AuthBrand />
        <div className="auth-heading">
          <h1>Secure the console</h1>
          <p>
            The console signs into every product, so a second factor is
            required before it opens.
          </p>
        </div>
        <div className="auth-card">
          {secret ? (
            <>
              <p className="small muted" style={{ marginTop: 0 }}>
                Add this secret to your authenticator, then enter the current
                code.
              </p>
              <p
                className="small"
                style={{ fontFamily: "monospace", wordBreak: "break-all" }}
              >
                {secret}
              </p>
              <p
                className="small muted"
                style={{ wordBreak: "break-all", marginTop: 0 }}
              >
                {totpUri(secret, user.email, "MyLittleBA console")}
              </p>
              {searchParams.error && (
                <div className="error" style={{ marginTop: 12 }}>
                  That code did not match. Try the next one.
                </div>
              )}
              <form action={confirmConsoleMfa}>
                <label htmlFor="code">6-digit code</label>
                <input
                  id="code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                />
                <button className="btn" type="submit">
                  Confirm and enable
                </button>
              </form>
            </>
          ) : (
            <form action={startConsoleMfa}>
              <p className="small muted" style={{ marginTop: 0 }}>
                You will add one secret to your authenticator. Next sign-in
                asks for a 6-digit code.
              </p>
              <button className="btn" type="submit">
                Set up two-factor
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
