/**
 * Rate limiting with two backends.
 *
 * - In-process (default): a Map. MyLittleBA normally runs one long-lived Node
 *   process, so this stops password guessing and signup floods.
 * - Shared (optional): Upstash Redis over REST, configured with
 *   `RATE_LIMIT_REDIS_URL` + `RATE_LIMIT_REDIS_TOKEN`. Use it when the app runs
 *   more than one instance, where per-process counters multiply the limit.
 *
 * `consume` stays synchronous for existing call sites; security-sensitive paths
 * use `consumeShared` so they get the shared backend when it is configured.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export interface LimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function consume(key: string, limit: number, windowMs: number): LimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function reset(key: string): void {
  buckets.delete(key);
}

interface SharedConfig {
  url: string;
  token: string;
}

function sharedConfig(): SharedConfig | null {
  const url = (process.env.RATE_LIMIT_REDIS_URL ?? "").trim().replace(/\/$/, "");
  const token = (process.env.RATE_LIMIT_REDIS_TOKEN ?? "").trim();
  return url && token ? { url, token } : null;
}

async function upstash(args: SharedConfig, command: unknown[]): Promise<unknown> {
  const res = await fetch(`${args.url}/pipeline`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${args.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify([command]),
    cache: "no-store",
    // Never let a slow limiter stall a login for long.
    signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) throw new Error(`rate limiter ${res.status}`);
  const data = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  const first = data?.[0];
  if (!first || first.error) throw new Error(first?.error ?? "rate limiter error");
  return first.result;
}

/**
 * Shared counter when Redis is configured, in-process otherwise. Failures fall
 * back to the local limiter rather than locking everyone out.
 */
export async function consumeShared(
  key: string,
  limit: number,
  windowMs: number
): Promise<LimitResult> {
  const cfg = sharedConfig();
  if (!cfg) return consume(key, limit, windowMs);

  try {
    const redisKey = `rl:${key}`;
    // INCR and set the TTL only on the first hit in the window.
    const results = (await upstash(cfg, ["INCR", redisKey])) as number;
    if (results === 1) {
      await upstash(cfg, ["PEXPIRE", redisKey, windowMs]);
    }
    if (results > limit) {
      const ttl = Number((await upstash(cfg, ["PTTL", redisKey])) ?? -1);
      if (ttl < 0) {
        // A key without a TTL would block forever; restore the window.
        await upstash(cfg, ["PEXPIRE", redisKey, windowMs]);
        return { allowed: false, retryAfterSeconds: Math.ceil(windowMs / 1000) };
      }
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(ttl / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    return consume(key, limit, windowMs);
  }
}

/** Clear a counter in both backends. Failures are ignored. */
export async function resetShared(key: string): Promise<void> {
  reset(key);
  const cfg = sharedConfig();
  if (!cfg) return;
  try {
    await upstash(cfg, ["DEL", `rl:${key}`]);
  } catch {
    // A stale shared counter expires on its own.
  }
}

// Keep the map from growing without bound in a long-running process.
const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, 60_000) as unknown as { unref?: () => void };
sweeper.unref?.();
