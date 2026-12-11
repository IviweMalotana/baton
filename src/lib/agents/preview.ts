import type { AgentContext } from "./types";
import { assertPublicHttpUrl, UnsafeUrlError } from "../net/safe-url";

/**
 * Per-branch preview URLs.
 *
 * The builder commits the change to a branch; if the company configured a
 * preview-URL template, we resolve that branch's temporary deployment URL and
 * point the browser tests at it — so acceptance / bug-fix / regression verify
 * the ACTUAL change, not the current live app.
 *
 * We deliberately NEVER fall back to the production app URL for an unmerged
 * branch: that URL does not contain the change, so a browser check there could
 * neither prove nor disprove it. Without a live preview the target is "none"
 * and the tester decides whether code review is an acceptable substitute — or,
 * when browser verification is required, fails the run.
 *
 * The template uses placeholders:
 *   {branch}   → the build branch, URL-sanitized (e.g. MyLittleBA-ab12cd34)
 *   {repo}     → "owner/name"
 *   {repoName} → "name"
 * e.g. "https://app-{branch}.up.railway.app"
 */

/** Sanitize a git branch for use in a hostname/path (matches Vercel/Railway). */
export function slugBranch(branch: string): string {
  return branch
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

export function buildPreviewUrl(template: string, branch: string, repo?: string | null): string {
  const repoName = repo?.split("/")[1] ?? "";
  return template
    .replace(/\{branch\}/g, slugBranch(branch))
    .replace(/\{repo\}/g, repo ?? "")
    .replace(/\{repoName\}/g, repoName)
    .replace(/\/+$/, "");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll until the URL responds (server up), or the deadline passes. */
export async function waitForUrl(
  url: string,
  opts: { timeoutMs: number; onTick?: () => void }
): Promise<boolean> {
  // Refuse private/loopback/metadata targets before the worker connects: the
  // URL comes from tenant configuration.
  try {
    await assertPublicHttpUrl(url);
  } catch {
    return false;
  }
  const deadline = Date.now() + opts.timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: "GET", redirect: "manual" });
      // Any non-5xx means a server is answering (deploy is live).
      if (res.status < 500) return true;
    } catch {
      // not reachable yet
    }
    opts.onTick?.();
    await sleep(10000);
  }
  return false;
}

export interface ResolvedTarget {
  url: string | null;
  source: "preview" | "appBaseUrl" | "none";
  /**
   * When `url` is null, why it could not be resolved and what the operator can
   * do about it. Used verbatim in fail-closed messages.
   */
  reason?: string;
}

/**
 * Resolve the URL the browser tests should run against for this build. Prefers
 * a live per-branch preview. If no template is configured (or the preview never
 * comes up) the target is null — a production URL would not contain the change.
 */
export async function resolveTestTarget(
  ctx: AgentContext,
  branch: string,
  log: (msg: string) => Promise<void>
): Promise<ResolvedTarget> {
  const template = ctx.previewUrlTemplate;
  if (template) {
    const url = buildPreviewUrl(template, branch, ctx.repo);
    try {
      await assertPublicHttpUrl(url);
    } catch (error) {
      const reason =
        error instanceof UnsafeUrlError
          ? `the preview URL ${url} is not allowed: ${error.message}`
          : `the preview URL ${url} could not be validated`;
      await log(`Refusing to browse ${url} — ${reason}.`);
      return { url: null, source: "none", reason };
    }
    await log(`Waiting for the branch preview to come live at ${url}…`);
    const ready = await waitForUrl(url, { timeoutMs: 180000 });
    if (ready) {
      await log(`Preview is live — verifying the actual change at ${url}.`);
      return { url, source: "preview" };
    }

    const reason =
      `the branch preview at ${url} did not respond within 3 minutes. Check that the ` +
      `deploy for branch "${branch}" succeeded and that the preview URL template is ` +
      `correct (e.g. https://app-{branch}.up.railway.app)`;
    await log(
      `Preview did not come up in time — ${reason}. ` +
        `Without a live preview a browser check cannot exercise this branch.`
    );
    return { url: null, source: "none", reason };
  }

  // No preview configured. We deliberately do NOT browser-test the production
  // app URL here: it doesn't contain the branch's change, so a browser check
  // could never pass for an unmerged change.
  const reason =
    "no per-branch preview URL template is configured, so there is no address that " +
    "contains this branch's change. Add a preview template in Settings (for example " +
    "https://app-{branch}.up.railway.app) and confirm branch deploys succeed, or accept " +
    "code-review-only verification (by turning off \"Require browser verification\")";
  await log(
    `No per-branch preview URL configured — ${reason}. ` +
      "The production app URL is intentionally not used for an unmerged branch."
  );
  return { url: null, source: "none", reason };
}
