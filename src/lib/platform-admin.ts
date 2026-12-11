import { env } from "./env";

/**
 * Platform administration is separate from company roles. A person is a MyLittleBA
 * admin if their user row is flagged, or their email is listed in
 * PLATFORM_ADMIN_EMAILS (comma-separated). The env list exists so the first
 * admin can bootstrap before anyone can flip the flag.
 */
export function parseAdminEmails(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return parseAdminEmails(env.PLATFORM_ADMIN_EMAILS).includes(email.toLowerCase());
}

export function isPlatformAdmin(input: {
  email: string;
  isPlatformAdmin?: boolean | null;
}): boolean {
  return Boolean(input.isPlatformAdmin) || isAdminEmail(input.email);
}
