"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import { auditEvent } from "@/lib/audit";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotp,
} from "@/lib/totp";

const RECOVERY_COOKIE = "mylittleba_console_mfa_recovery";

/**
 * Console-only TOTP enrolment.
 *
 * The console is the single sign-in for every product, so a platform admin
 * without a second factor must not reach it. These actions keep the whole
 * setup on the console host instead of bouncing to the product settings page
 * (which has a different, host-only session).
 */

export async function startConsoleMfa(): Promise<void> {
  const user = await requireUser();
  if (!user.isPlatformAdmin) redirect("/console");

  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { mfaEnabledAt: true },
  });
  if (dbUser?.mfaEnabledAt) redirect("/console");

  await db.user.update({
    where: { id: user.id },
    data: { mfaSecretCipher: encryptSecret(generateTotpSecret()) },
  });
  redirect("/console/login/mfa-setup?step=confirm");
}

export async function confirmConsoleMfa(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!user.isPlatformAdmin) redirect("/console");

  const code = String(formData.get("code") ?? "").trim();
  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { mfaSecretCipher: true, mfaEnabledAt: true },
  });
  if (!dbUser?.mfaSecretCipher || dbUser.mfaEnabledAt) {
    redirect("/console/login/mfa-setup");
  }

  const secret = decryptSecret(dbUser.mfaSecretCipher);
  if (!secret || !verifyTotp(secret, code)) {
    redirect("/console/login/mfa-setup?error=invalid");
  }

  const recoveryCodes = generateRecoveryCodes(10);
  await db.user.update({
    where: { id: user.id },
    data: {
      mfaEnabledAt: new Date(),
      mfaRecoveryHashes: JSON.stringify(recoveryCodes.map(hashRecoveryCode)),
    },
  });
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "mfa.enabled",
  });

  (await cookies()).set(RECOVERY_COOKIE, JSON.stringify(recoveryCodes), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/console",
    maxAge: 60 * 10,
  });
  redirect("/console/login/mfa-setup?done=1");
}

export async function finishConsoleMfa(): Promise<void> {
  (await cookies()).delete({ name: RECOVERY_COOKIE, path: "/console" });
  redirect("/console");
}
