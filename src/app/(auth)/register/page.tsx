import { AuthBrand, RegisterForm } from "@/components/RegisterForm";
import { demoEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function RegisterPage() {
  return (
    <div className="auth-page">
      <div className="auth-panel">
        <AuthBrand />
        <RegisterForm demo={demoEnabled()} />
      </div>
    </div>
  );
}
