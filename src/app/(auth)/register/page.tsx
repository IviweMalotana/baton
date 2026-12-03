import { AuthBrand, RegisterForm } from "@/components/RegisterForm";

export default function RegisterPage() {
  return (
    <div className="auth-page">
      <div className="auth-panel">
        <AuthBrand />
        <RegisterForm />
      </div>
    </div>
  );
}