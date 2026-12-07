import { AuthBrand } from "@/components/RegisterForm";
import { ConsoleLoginForm } from "./ConsoleLoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "Platform console" } };

/**
 * Console sign-in. Served on the console host by the middleware rewrite; the
 * session cookie is host-only, so this login is separate from the BA app.
 */
export default function ConsoleLoginPage() {
  return (
    <div className="auth-page">
      <div className="auth-panel">
        <AuthBrand />

        <div className="auth-heading">
          <h1>Platform console</h1>
          <p>Owner access. Aggregates only, across every product.</p>
        </div>

        <div className="auth-card">
          <ConsoleLoginForm />
        </div>

        <p className="auth-switch">
          Platform admins only. Product workspaces sign in on their own host.
        </p>
      </div>
    </div>
  );
}
