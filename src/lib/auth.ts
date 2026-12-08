import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { env } from "./env";
import { db } from "./db";
import type { Role } from "./domain";
import { isPlatformAdmin } from "./platform-admin";

const SESSION_COOKIE = "baton_session";
const secret = new TextEncoder().encode(env.AUTH_SECRET);

export interface SessionPayload {
  userId: string;
  email: string;
  /** Session version at issue time; a mismatch revokes the cookie. */
  sv?: number;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSession(payload: SessionPayload): Promise<void> {
  const user = await db.user.findUnique({
    where: { id: payload.userId },
    select: { sessionVersion: true },
  });
  const token = await new SignJWT({ ...payload, sv: user?.sessionVersion ?? 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);

  cookies().set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

/* ---------------------------------------------------------------- MFA gate */

const MFA_COOKIE = "baton_mfa";

/** Short-lived proof that the password step passed, awaiting a TOTP code. */
export async function createMfaPending(userId: string): Promise<void> {
  const token = await new SignJWT({ userId, purpose: "mfa" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(secret);
  cookies().set(MFA_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // Covers both the product MFA page (/login/mfa) and the console's own
    // (/console/login/mfa). A path of "/login" would never reach the console.
    path: "/",
    maxAge: 60 * 10,
  });
}

export async function readMfaPending(): Promise<string | null> {
  const token = cookies().get(MFA_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret);
    if (payload.purpose !== "mfa" || typeof payload.userId !== "string") return null;
    return payload.userId;
  } catch {
    return null;
  }
}

export function clearMfaPending(): void {
  cookies().delete(MFA_COOKIE);
}

export function destroySession(): void {
  cookies().delete(SESSION_COOKIE);
}

export async function readSession(): Promise<SessionPayload | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret);
    return {
      userId: payload.userId as string,
      email: payload.email as string,
      sv: typeof payload.sv === "number" ? payload.sv : 0,
    };
  } catch {
    return null;
  }
}

/** Full current-user context including the active company membership. */
export interface CurrentUser {
  id: string;
  email: string;
  name: string | null;
  companyId: string;
  companyName: string;
  companySlug: string;
  role: Role;
  isPlatformAdmin: boolean;
  mfaEnabledAt: Date | null;
}

/**
 * Resolves the signed-in user and their (first) company membership. Returns
 * null when unauthenticated or the user belongs to no company.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await readSession();
  if (!session) return null;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    include: { memberships: { include: { company: true }, take: 1 } },
  });
  if (!user || user.memberships.length === 0) return null;

  // A bumped session version invalidates every cookie issued before it.
  if ((session.sv ?? 0) !== (user.sessionVersion ?? 0)) return null;

  const membership = user.memberships[0];
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    companyId: membership.companyId,
    companyName: membership.company.name,
    companySlug: membership.company.slug,
    role: membership.role as Role,
    isPlatformAdmin: isPlatformAdmin({
      email: user.email,
      isPlatformAdmin: user.isPlatformAdmin,
    }),
    mfaEnabledAt: user.mfaEnabledAt,
  };
}

/**
 * Role helpers — keep authorization checks readable at call sites.
 *
 * The role union is defined in `src/lib/domain.ts`. Owners/admins can manage
 * the workspace; the delivery roles (BA, product, developer, QA) can run the
 * pipeline and verification. Legacy `COLLABORATOR` rows keep working because
 * they pre-date the expanded role set.
 */
const MANAGER_ROLES: Role[] = ["OWNER", "ADMIN"];
const PIPELINE_ROLES: Role[] = [
  ...MANAGER_ROLES,
  "BA",
  "PRODUCT",
  "DEVELOPER",
  "QA",
  "COLLABORATOR", // legacy role kept for existing memberships
];
const VERIFICATION_ROLES: Role[] = [
  ...MANAGER_ROLES,
  "BA",
  "DEVELOPER",
  "QA",
  "COLLABORATOR",
];
const PRODUCT_ROLES: Role[] = [...MANAGER_ROLES, "BA", "PRODUCT"];

function hasRole(roles: Role[], role: Role): boolean {
  return roles.includes(role);
}

export const can = {
  manageMembers: (role: Role) => hasRole(MANAGER_ROLES, role),
  manageCompany: (role: Role) => hasRole(MANAGER_ROLES, role),
  /** Own or shape the product/requirements side of the pipeline. */
  manageProduct: (role: Role) => hasRole(PRODUCT_ROLES, role),
  runPipeline: (role: Role) => hasRole(PIPELINE_ROLES, role),
  /** Run acceptance / bug-fix / regression verification. */
  runVerification: (role: Role) => hasRole(VERIFICATION_ROLES, role),
  fileRequests: (_role: Role) => true,
};
