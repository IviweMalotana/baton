"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import {
  clearMfaPending,
  createSession,
  destroySession,
  hashPassword,
  readMfaPending,
  verifyPassword,
} from "@/lib/auth";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import { auditEvent } from "@/lib/audit";
import { consumeShared, resetShared } from "@/lib/rate-limit";
import { isBreachedPassword } from "@/lib/password-safety";
import { safeNext } from "@/lib/safe-next";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchRecoveryCode,
  verifyTotp,
} from "@/lib/totp";

const RECOVERY_COOKIE = "mylittleba_mfa_recovery";
const MIN_PASSWORD = 10;

export async function updatePassword(formData: FormData): Promise<void> {
  const user = await requireUser();
  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (
    !current ||
    !next ||
    next !== confirm ||
    next.length < MIN_PASSWORD ||
    // bcrypt truncates at 72 bytes; reject rather than accept a tail that is
    // not part of the hash.
    Buffer.byteLength(next, "utf8") > 72
  ) {
    redirect("/settings/security?password=invalid");
  }

  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser?.passwordHash) redirect("/settings/security?password=invalid");

  const valid = await verifyPassword(current, dbUser.passwordHash);
  if (!valid) redirect("/settings/security?password=invalid");

  if (await isBreachedPassword(next)) {
    redirect("/settings/security?password=breached");
  }

  await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(next),
      // Changing a password signs other devices out.
      sessionVersion: { increment: 1 },
    },
  });
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "session.revoked",
    metadata: { reason: "password_changed" },
  });

  // Keep this device signed in with the new session version.
  await createSession({ userId: user.id, email: user.email });
  revalidatePath("/settings/security");
  redirect("/settings/security?password=updated");
}

/** Sign out every device, including this one. */
export async function revokeAllSessions(): Promise<void> {
  const user = await requireUser();
  await db.user.update({
    where: { id: user.id },
    data: { sessionVersion: { increment: 1 } },
  });
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "session.revoked",
    metadata: { reason: "sign_out_everywhere" },
  });
  destroySession();
  redirect("/login?revoked=1");
}

/** Step 1: generate and store an unverified secret. */
export async function startMfaSetup(): Promise<void> {
  const user = await requireUser();
  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { mfaEnabledAt: true },
  });
  if (dbUser?.mfaEnabledAt) redirect("/settings/security?mfa=already");

  await db.user.update({
    where: { id: user.id },
    data: { mfaSecretCipher: encryptSecret(generateTotpSecret()) },
  });
  revalidatePath("/settings/security");
  redirect("/settings/security?mfa=setup");
}

/** Step 2: verify one code, enable MFA and issue recovery codes. */
export async function confirmMfaSetup(formData: FormData): Promise<void> {
  const user = await requireUser();
  const code = String(formData.get("code") ?? "");
  const dbUser = await db.user.findUnique({
    where: { id: user.id },
    select: { mfaSecretCipher: true, mfaEnabledAt: true },
  });
  if (!dbUser?.mfaSecretCipher || dbUser.mfaEnabledAt) {
    redirect("/settings/security?mfa=missing");
  }

  const secret = decryptSecret(dbUser.mfaSecretCipher);
  if (!secret || !verifyTotp(secret, code)) {
    redirect("/settings/security?mfa=invalid");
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

  // One-time display. The cookie is short-lived and never stored in the DB.
  (await cookies()).set(RECOVERY_COOKIE, JSON.stringify(recoveryCodes), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/settings/security",
    maxAge: 60 * 10,
  });

  revalidatePath("/settings/security");
  redirect("/settings/security?mfa=enabled");
}

export async function disableMfa(formData: FormData): Promise<void> {
  const user = await requireUser();
  const password = String(formData.get("password") ?? "");

  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser?.passwordHash || !(await verifyPassword(password, dbUser.passwordHash))) {
    redirect("/settings/security?mfa=bad_password");
  }

  await db.user.update({
    where: { id: user.id },
    data: { mfaSecretCipher: null, mfaEnabledAt: null, mfaRecoveryHashes: "[]" },
  });
  await auditEvent({
    companyId: user.companyId,
    actorId: user.id,
    actorEmail: user.email,
    action: "mfa.disabled",
  });
  revalidatePath("/settings/security");
  redirect("/settings/security?mfa=disabled");
}

/** Login step 2: a TOTP code or a one-time recovery code. */
export async function verifyMfaLogin(
  _prev: { error?: string } | undefined,
  formData: FormData
): Promise<{ error?: string }> {
  const userId = await readMfaPending();
  const next = safeNext(formData.get("next"));
  if (!userId) {
    redirect(next.startsWith("/console") ? "/console/login" : "/login");
  }

  const code = String(formData.get("code") ?? "").trim();
  const dbUser = await db.user.findUnique({ where: { id: userId } });
  if (!dbUser) redirect("/login");

  // A six-digit code has 1e6 values; without a cap the pending session can be
  // ground through. Five attempts, then the pending cookie is destroyed.
  const gate = await consumeShared(`mfa:${userId}`, 5, 10 * 60 * 1000);
  if (!gate.allowed) {
    clearMfaPending();
    await auditEvent({
      actorId: userId,
      actorEmail: dbUser.email,
      action: "mfa.failed",
      metadata: { reason: "too_many_attempts" },
    });
    redirect(next.startsWith("/console") ? "/console/login" : "/login?mfa=locked");
  }

  let ok = false;
  if (dbUser.mfaSecretCipher) {
    const secret = decryptSecret(dbUser.mfaSecretCipher);
    if (secret && verifyTotp(secret, code)) ok = true;
  }
  if (!ok) {
    let hashes: string[] = [];
    try {
      const parsed = JSON.parse(dbUser.mfaRecoveryHashes);
      hashes = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      hashes = [];
    }
    const result = matchRecoveryCode(code, hashes);
    if (result.matched) {
      ok = true;
      await db.user.update({
        where: { id: userId },
        data: { mfaRecoveryHashes: JSON.stringify(result.remaining) },
      });
      await auditEvent({
        actorId: userId,
        actorEmail: dbUser.email,
        action: "mfa.recovery_used",
        metadata: { remaining: result.remaining.length },
      });
    }
  }

  if (!ok) {
    await auditEvent({
      actorId: userId,
      actorEmail: dbUser.email,
      action: "mfa.failed",
      metadata: { reason: "invalid_code" },
    });
    return { error: "That code is not valid. Try the next one." };
  }

  await resetShared(`mfa:${userId}`);
  clearMfaPending();
  await createSession({ userId, email: dbUser.email });
  redirect(next);
}
