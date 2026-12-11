import { createHash } from "crypto";

/**
 * Breached-password screening using Have I Been Pwned's k-anonymity range API.
 *
 * Only the first five characters of the SHA-1 hash leave the server; the
 * service returns every suffix with a count in that range. Requests are
 * best-effort: a timeout or outage must not block sign-up, so the check fails
 * open (treats the password as not breached) and the event is logged.
 */

const RANGE_URL = "https://api.pwnedpasswords.com/range/";
const TIMEOUT_MS = 2000;

export interface BreachLookup {
  prefix: string;
  suffix: string;
}

/** Split a password into the HIBP range prefix (5 chars) and the suffix. */
export function breachLookup(password: string): BreachLookup {
  const hash = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  return { prefix: hash.slice(0, 5), suffix: hash.slice(5) };
}

/**
 * Parse a HIBP range response (`SUFFIX:count` per line) and return the count for
 * one suffix (0 when absent). Pure, so it can be tested without the network.
 */
export function breachCount(body: string, suffix: string): number {
  const wanted = suffix.toUpperCase();
  for (const line of body.split("\n")) {
    const [candidate, count] = line.trim().split(":");
    if (!candidate || candidate.toUpperCase() !== wanted) continue;
    const parsed = Number.parseInt(count ?? "0", 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export async function isBreachedPassword(password: string): Promise<boolean> {
  if (!password) return false;
  try {
    const { prefix, suffix } = breachLookup(password);
    const res = await fetch(RANGE_URL + prefix, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`[password] breach check returned ${res.status}`);
      return false;
    }
    const body = await res.text();
    return breachCount(body, suffix) > 0;
  } catch (error) {
    // Fail open: availability of sign-up beats a blocking dependency.
    console.warn("[password] breach check skipped:", (error as Error).message);
    return false;
  }
}
