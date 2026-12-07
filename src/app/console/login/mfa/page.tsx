import { AuthBrand } from "@/components/RegisterForm";
import { MfaForm } from "@/components/MfaForm";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "Platform console" } };

export default function ConsoleMfaPage() {
  return (
    <div className="auth-page">
      <div className="auth-panel">
        <AuthBrand />
        <MfaForm next="/console" />
      </div>
    </div>
  );
}
