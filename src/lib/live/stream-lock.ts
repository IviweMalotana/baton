/**
 * One live transcription stream per company at a time.
 *
 * The Deepgram key is server-side and long-lived, so an authenticated member
 * could otherwise open many streams and burn the balance. This lock is
 * in-process (MyLittleBA runs one worker process); it is a cost guard, not a
 * distributed quota.
 */

const MAX_STREAMS_PER_COMPANY = 1;
const STALE_AFTER_MS = 10 * 60 * 1000; // never hold a slot longer than a call

const active = new Map<string, { count: number; since: number }>();

export interface StreamLock {
  release: () => void;
}

export function acquireStream(companyId: string, now = Date.now()): StreamLock | null {
  const current = active.get(companyId);
  if (current && now - current.since > STALE_AFTER_MS) {
    active.delete(companyId);
  }
  const row = active.get(companyId);
  if (row && row.count >= MAX_STREAMS_PER_COMPANY) return null;
  active.set(companyId, {
    count: (row?.count ?? 0) + 1,
    since: row?.since ?? now,
  });

  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      const entry = active.get(companyId);
      if (!entry) return;
      if (entry.count <= 1) active.delete(companyId);
      else active.set(companyId, { count: entry.count - 1, since: entry.since });
    },
  };
}

/** Test helper: clear all locks. */
export function resetStreamLocks(): void {
  active.clear();
}
