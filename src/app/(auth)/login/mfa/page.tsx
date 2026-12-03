import { AuthBrand } from "@/components/RegisterForm";
import { MfaForm } from "@/components/MfaForm";

export default function MfaLoginPage() {
  return (
    <div className="auth-page">
      <div className="auth-panel">
        <AuthBrand />
        <MfaForm />
      </div>
    </div>
  );
}
