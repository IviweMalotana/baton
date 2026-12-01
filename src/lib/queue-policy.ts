/**
 * Pure retry policy for the durable job queue.
 *
 * Kept separate from `queue.ts` so the backoff maths can be unit-tested without
 * importing Prisma or the agent pipeline.
 */

export const MAX_ATTEMPTS = 3;
export const BASE_RETRY_DELAY_MS = 30_000;
export const MAX_RETRY_DELAY_MS = 10 * 60_000;

/** Delay before retrying the given attempt number (1-based). */
export function retryDelayMs(attempt: number): number {
  const exponential = BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attempt - 1);
  return Math.min(exponential, MAX_RETRY_DELAY_MS);
}

/**
 * Decide what happens after a failed attempt.
 *
 * `attempt` is the 1-based attempt that just failed. A job retries until
 * `MAX_ATTEMPTS`; only then does it become terminal.
 */
export function retryDecision(attempt: number): {
  retry: boolean;
  delayMs: number;
} {
  if (attempt < MAX_ATTEMPTS) {
    return { retry: true, delayMs: retryDelayMs(attempt) };
  }
  return { retry: false, delayMs: 0 };
}
