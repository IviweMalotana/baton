import { LoginForm } from "@/components/LoginForm";
import { demoEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginForm demo={demoEnabled()} />;
}
