import { getCiChecks, type CiCheck, type GhClient } from "../github";

/**
 * Wait for the target repository's own CI to finish on a build branch.
 *
 * MyLittleBA's builder cannot execute the target repo locally, so GitHub check-runs
 * and commit statuses are the executable source of truth for "does this branch
 * build/pass its tests?". A repo with no CI is not blocked — the result reports
 * `ran: false` so the pipeline can log the gap instead of pretending it tested.
 */

const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const FIRST_CHECK_GRACE_MS = 15_000;
const POLL_INTERVAL_MS = 15_000;

export interface CiWaitResult {
  /** False when a check failed or a check run never completed. */
  ok: boolean;
  /** True when at least one check was observed. */
  ran: boolean;
  timedOut: boolean;
  checks: CiCheck[];
  summary: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function describeChecks(checks: CiCheck[]): string {
  return checks
    .map((check) => `${check.name}: ${check.state}${check.url ? ` (${check.url})` : ""}`)
    .join("; ");
}

export async function waitForBranchChecks(args: {
  client: GhClient;
  branch: string;
  log: (message: string, data?: unknown) => Promise<void>;
  timeoutMs?: number;
}): Promise<CiWaitResult> {
  const timeoutMs = args.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const started = Date.now();
  let lastChecks: CiCheck[] = [];
  let lastPendingSummary = "";

  while (Date.now() - started < timeoutMs) {
    let checks: CiCheck[] = [];
    try {
      checks = await getCiChecks(args.client, args.branch);
    } catch (err) {
      return {
        ok: false,
        ran: false,
        timedOut: false,
        checks: [],
        summary: `Could not read CI checks for ${args.branch}: ${(err as Error).message}`,
      };
    }
    lastChecks = checks;

    if (checks.length === 0) {
      // Give a just-pushed branch time for its workflows to register. A repo
      // with no CI at all exits after the grace period instead of waiting 5 min.
      if (Date.now() - started < FIRST_CHECK_GRACE_MS) {
        await args.log(`No CI checks yet on ${args.branch}; waiting briefly for workflows to register.`);
        await sleep(3_000);
        continue;
      }
      return {
        ok: true,
        ran: false,
        timedOut: false,
        checks: [],
        summary: `No GitHub CI checks are configured for ${args.branch}; build/test verification was skipped.`,
      };
    }

    const failed = checks.filter((check) => check.state === "failure");
    const pending = checks.filter((check) => check.state === "pending");
    if (failed.length > 0) {
      return {
        ok: false,
        ran: true,
        timedOut: false,
        checks,
        summary: `CI failed on ${args.branch}: ${describeChecks(failed)}.`,
      };
    }
    if (pending.length === 0) {
      return {
        ok: true,
        ran: true,
        timedOut: false,
        checks,
        summary: `All ${checks.length} CI check(s) passed on ${args.branch}.`,
      };
    }

    const pendingSummary = `${pending.length}:${describeChecks(pending)}`;
    if (pendingSummary !== lastPendingSummary) {
      lastPendingSummary = pendingSummary;
      await args.log(
        `Waiting for ${pending.length} CI check(s) on ${args.branch}: ${describeChecks(pending)}`
      );
    }
    await sleep(POLL_INTERVAL_MS);
  }

  return {
    ok: false,
    ran: lastChecks.length > 0,
    timedOut: true,
    checks: lastChecks,
    summary: lastChecks.length
      ? `CI checks did not finish within 5 minutes on ${args.branch}: ${describeChecks(lastChecks)}.`
      : `No CI checks were observed on ${args.branch} within 5 minutes.`,
  };
}
