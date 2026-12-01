import { completeJson, aiReady } from "../ai/text";
import { features } from "../env";
import { compareCommits, getDefaultBranch, getFile, type DiffFile, type GhClient } from "../github";
import { canDriveBrowser } from "./browserAgent";
import { acceptanceTest, bugFixReview, regressionSweep, type CheckReport } from "./verification";
import type { AgentContext, BrdResult, BuildResult, VerificationResult } from "./types";

/**
 * The verification stage, split into three separately-tracked checks so each is
 * its own pipeline stage with its own UI card:
 *
 *  - runAcceptance — always runs; prefers real browser UX, falls back to a
 *    labelled code review of the diff when a browser is unavailable AND the
 *    company does not require browser verification, then to a labelled stub.
 *  - runBugFix     — only for bug requests when a browser target is available.
 *  - runRegression — only when a browser target is available.
 *
 * `target` is the resolved URL to test against (a per-branch preview when
 * available, else null — we never test an unmerged branch against production).
 * The browser path additionally needs an API key to plan steps.
 */

function browserTarget(target: string | null): string | null {
  return target && canDriveBrowser() ? target : null;
}

/** Actionable explanation of why browser verification could not run. */
function browserBlockedReason(target: string | null): string {
  if (!target) {
    return (
      "no per-branch preview URL could be resolved, so the change itself has no " +
      "address to exercise (an unmerged branch is deliberately not tested against " +
      "the production app URL)"
    );
  }
  return "no AI provider key is configured to plan and run the browser steps";
}

/**
 * Fail-closed result used when browser verification is mandatory but cannot
 * happen. It deliberately carries no passing code-review verdict: while the
 * company requires browser verification, code review is not a substitute.
 */
function browserRequiredFailure(
  kind: VerificationResult["kind"],
  why: string,
  report?: CheckReport
): VerificationResult {
  return {
    kind,
    passed: false,
    summary:
      `Browser verification is required, but ${why}. ` +
      `Add a working per-branch preview URL template in Settings (for example ` +
      `https://app-{branch}.up.railway.app) and confirm branch deploys succeed, ` +
      `or turn off "Require browser verification".`,
    output: [
      ...(report?.lines ?? []),
      `FAIL  Browser verification required — ${why}.`,
      "NOTE  Code review cannot substitute while browser verification is required.",
    ],
    screenshots: report?.screenshots ?? [],
  };
}

export async function runAcceptance(
  ctx: AgentContext,
  build: BuildResult,
  brd: BrdResult,
  target: string | null
): Promise<VerificationResult> {
  const required = Boolean(ctx.requireBrowserVerification);
  const url = browserTarget(target);

  if (url) {
    try {
      await ctx.log(`Acceptance testing against the running app at ${url}.`);
      const report = await acceptanceTest(ctx, brd, url);
      if (report.passed) return fromReport("acceptance", report);

      // A browser check that actually ran and asserted is authoritative. Never
      // replace it with a passing code review — that was the silent-pass bug.
      if (!report.infraFailure) {
        await ctx.log(
          "Browser acceptance produced a failing assertion; not falling back to code review."
        );
        return fromReport("acceptance", report);
      }

      // The browser could not run (launch/sign-in failure). Soft-skip only when
      // the company does not REQUIRE browser verification.
      await ctx.log(`Browser acceptance could not run: ${report.lines.join(" | ")}`, {
        infraFailure: true,
      });
      if (required) {
        return browserRequiredFailure(
          "acceptance",
          "the browser run could not complete (launch, sign-in, or navigation failed)",
          report
        );
      }
      await ctx.log(
        "Falling back to code review only — the result is NOT browser-verified."
      );
    } catch (err) {
      await ctx.log(`Browser acceptance errored: ${(err as Error).message}`);
      if (required) {
        return browserRequiredFailure(
          "acceptance",
          `the browser run errored (${(err as Error).message})`
        );
      }
      await ctx.log(
        "Falling back to code review only — the result is NOT browser-verified."
      );
    }
  } else if (required) {
    return browserRequiredFailure("acceptance", browserBlockedReason(target));
  } else {
    await ctx.log(
      "No browser target — acceptance verifies the committed diff by code review only (NOT browser-verified)."
    );
  }

  if (ctx.githubToken && ctx.repo && build.committed && features.ai && aiReady()) {
    try {
      return await codeAcceptanceReview(ctx, build, brd);
    } catch (err) {
      await ctx.log(`Code acceptance review failed (${(err as Error).message}); using stub.`);
    }
  }

  return stubAcceptance(required);
}

/**
 * Last-resort placeholder when neither a browser nor a code reviewer could run.
 * It is labelled as a stub so nobody mistakes it for browser-level QA.
 */
function stubAcceptance(required: boolean): VerificationResult {
  return {
    kind: "acceptance",
    passed: !required,
    summary: required
      ? "Acceptance could not be verified: browser verification is required but no browser or code reviewer was available."
      : "Tester stub — acceptance was NOT verified (the browser check could not run and no code-review fallback was available). This is not browser-level QA.",
    output: [
      "SKIP  Browser UX acceptance — no usable preview/auth session, or no AI key",
      "SKIP  Code review — unavailable (no GitHub token/repo, no committed build, or no AI key)",
      "STUB  Placeholder result; treat as unverified, not as passing evidence.",
    ],
    screenshots: [],
  };
}

export async function runBugFix(
  ctx: AgentContext,
  target: string | null
): Promise<VerificationResult | null> {
  const required = Boolean(ctx.requireBrowserVerification);
  const url = browserTarget(target);
  if (!url) {
    if (required && ctx.request.type === "BUG") {
      return browserRequiredFailure("bugfix", browserBlockedReason(target));
    }
    return null;
  }
  if (ctx.request.type !== "BUG") return null;
  await ctx.log(`Bug-fix review: re-checking the reported failure at ${url}.`);
  const report = await bugFixReview(ctx, url);

  // Bug re-checks have no code-review equivalent. An infra failure is a hard
  // failure when browser QA is mandatory; otherwise skip it explicitly rather
  // than inventing a pass.
  if (report.infraFailure && !required) {
    await ctx.log(
      `Bug-fix browser re-check could not run (${report.lines.join(" | ")}); skipping — browser verification is not required.`
    );
    return null;
  }
  return fromReport("bugfix", report);
}

export async function runRegression(
  ctx: AgentContext,
  brd: BrdResult,
  target: string | null
): Promise<VerificationResult | null> {
  const required = Boolean(ctx.requireBrowserVerification);
  const url = browserTarget(target);
  if (!url) {
    if (required) {
      return browserRequiredFailure("regression", browserBlockedReason(target));
    }
    return null;
  }
  await ctx.log(`Regression sweep against ${url}.`);
  const report = await regressionSweep(ctx, brd, url);

  if (report.infraFailure && !required) {
    await ctx.log(
      `Regression sweep could not run (${report.lines.join(" | ")}); skipping — browser verification is not required.`
    );
    return null;
  }
  return fromReport("regression", report);
}

function fromReport(
  kind: VerificationResult["kind"],
  report: CheckReport
): VerificationResult {
  const failLine = report.lines.find((l) => l.startsWith("FAIL"));
  return {
    kind,
    passed: report.passed,
    summary: report.passed
      ? `${report.label} passed.`
      : `${report.label} failed${failLine ? ` — ${failLine.replace(/^FAIL\s+/, "")}` : "."}`,
    output: report.lines,
    screenshots: report.screenshots,
  };
}

// --- Fallback: LLM review of the committed code against the criteria ---

export const REVIEW_SYSTEM = `You are a precise QA reviewer judging a CODE DIFF against acceptance criteria.

You are given the unified diff of the change (lines starting with "-" were
removed, "+" were added). Base your judgment ONLY on the diff, and read it
literally — an added "+" line IS present in the new code.

For each criterion, assign a "verdict":
- "pass": the diff clearly satisfies it. QUOTE the specific "+"/"-" diff line
  that supports this in "note".
- "fail": the diff CONTRADICTS the criterion, or omits a required code change
  that the diff itself would have to contain. This is the only verdict that
  blocks the change.
- "unverifiable": judging the criterion requires something a code diff cannot
  show — the RENDERED result, visual appearance, layout, typography/styling
  consistency with OTHER files, runtime behavior, or non-interference with
  sibling elements at runtime. There is no live preview to render against.

CRITICAL: Do NOT mark a criterion "fail" merely because you cannot see the
rendered page or other files. If you lack the means to verify it from the diff,
it is "unverifiable" (informational, non-blocking) — never "fail". Reserve
"fail" for a concrete contradiction or a genuinely missing code change.

Reply with a single JSON object only:
{ "summary": string, "results": [ { "criterion": string, "verdict": "pass" | "fail" | "unverifiable", "note": string } ] }`;

/**
 * Injectable dependencies for {@link codeAcceptanceReview}. Real code uses the
 * GitHub + configured-provider implementations ({@link defaultReviewDeps}); tests pass a
 * fixed diff and a stub completion so a known-correct diff can assert a PASS
 * verdict deterministically, without network.
 */
export interface AcceptanceReviewDeps {
  /** Resolve the repo's default branch name (the diff base). */
  getBase: (client: GhClient) => Promise<string>;
  /** The unified diff of `head` vs `base` (GitHub's authoritative patch). */
  getDiff: (client: GhClient, base: string, head: string) => Promise<DiffFile[]>;
  /** Full contents of a file at a ref, or null — used when patches are omitted. */
  getFileContents: (client: GhClient, path: string, ref: string) => Promise<string | null>;
  /** Ask the model to judge the criteria against the diff, returning JSON. */
  complete: (args: { system: string; user: string; maxTokens: number }) => Promise<Record<string, unknown>>;
}

const defaultReviewDeps: AcceptanceReviewDeps = {
  getBase: async (client) => (await getDefaultBranch(client)).base,
  getDiff: (client, base, head) => compareCommits(client, base, head),
  getFileContents: async (client, path, ref) => (await getFile(client, path, ref))?.contents ?? null,
  complete: (args) => completeJson(args),
};

/** Assemble the reviewer's user prompt from the criteria and the diff. Pure. */
export function buildReviewPrompt(
  acceptanceCriteria: string[],
  diffFiles: DiffFile[],
  extraContents: { path: string; contents: string }[] = []
): string {
  const diffText = diffFiles.length
    ? diffFiles
        .map((f) => {
          const header = `=== ${f.filename} (${f.status}, +${f.additions}/-${f.deletions}) ===`;
          // Fall back to the branch's file content if GitHub omitted the patch.
          return `${header}\n${f.patch ?? "(patch unavailable)"}`;
        })
        .join("\n\n")
    : "(no file differences found between base and branch)";

  const contentBlock = extraContents.length
    ? `\n\nFull contents (patches were unavailable):\n${extraContents
        .map((f) => `=== ${f.path} (full contents) ===\n${f.contents}`)
        .join("\n\n")}`
    : "";

  return `Acceptance criteria:\n${acceptanceCriteria
    .map((c, i) => `${i + 1}. ${c}`)
    .join("\n")}\n\nUnified diff of the change:\n${diffText}${contentBlock}\n\nJudge each criterion against the diff and return JSON.`;
}

type Verdict = "pass" | "fail" | "unverifiable";

/** Normalize a criterion's verdict, tolerating the older boolean `passed` shape. */
function toVerdict(o: { verdict?: unknown; passed?: unknown }): Verdict {
  const v = String(o.verdict ?? "").toLowerCase();
  if (v === "pass" || v === "fail" || v === "unverifiable") return v;
  if (typeof o.passed === "boolean") return o.passed ? "pass" : "fail";
  // Unknown/ambiguous → treat as unverifiable so a parse gap never hard-fails.
  return "unverifiable";
}

/**
 * Turn the reviewer's raw JSON into a VerificationResult. Pure. Throws on empty.
 *
 * Only a "fail" verdict blocks the run. "unverifiable" criteria — those needing
 * a rendered page, visual/layout/typography, or cross-file/runtime checks that a
 * diff can't show (there's no preview configured) — are reported informationally
 * and never fail acceptance.
 *
 * The summary and output are explicitly labelled "code-review only (not
 * browser-verified)": unverifiable criteria are not passing evidence, and a
 * review where nothing was actually confirmed must never read as browser-level
 * QA.
 */
export function interpretReviewResult(json: Record<string, unknown>): VerificationResult {
  const results = Array.isArray(json.results)
    ? (json.results as unknown[]).map((r) => {
        const o = r as { criterion?: unknown; verdict?: unknown; passed?: unknown; note?: unknown };
        return {
          criterion: String(o.criterion ?? ""),
          verdict: toVerdict(o),
          note: String(o.note ?? ""),
        };
      })
    : [];
  if (results.length === 0) throw new Error("Reviewer returned no results");

  const failed = results.filter((r) => r.verdict === "fail");
  const passedCount = results.filter((r) => r.verdict === "pass").length;
  const unverifiable = results.filter((r) => r.verdict === "unverifiable").length;
  // The change passes acceptance unless the diff actually CONTRADICTS a criterion.
  const passed = failed.length === 0;

  const label = (v: Verdict) => (v === "pass" ? "PASS" : v === "fail" ? "FAIL" : "N/A ");
  const output = results.map(
    (r) => `${label(r.verdict)} ${r.criterion}${r.note ? ` — ${r.note}` : ""}`
  );

  const tail = unverifiable
    ? ` (${unverifiable} not verifiable from the diff — no preview configured)`
    : "";
  const base =
    String(json.summary ?? "").trim() ||
    (passed
      ? `${passedCount}/${results.length} acceptance criteria met by code review${tail}.`
      : `${failed.length} criterion(a) contradicted by the diff${tail}.`);

  const codeReviewOnly = "Code-review only (not browser-verified)";
  // Nothing was actually confirmed: be explicit that this is not browser QA.
  const nothingVerified =
    passed && passedCount === 0
      ? " No acceptance criterion could be confirmed from the diff; this is not browser-level QA."
      : "";
  const summary = `${codeReviewOnly}. ${base}${nothingVerified}`;

  output.push(
    `NOTE  ${codeReviewOnly}${
      unverifiable ? ` — ${unverifiable} criterion(a) need a rendered preview or runtime check` : ""
    }.`
  );

  return { kind: "acceptance", passed, summary, output, screenshots: [] };
}

export async function codeAcceptanceReview(
  ctx: AgentContext,
  build: BuildResult,
  brd: BrdResult,
  deps: AcceptanceReviewDeps = defaultReviewDeps
): Promise<VerificationResult> {
  const client: GhClient = { token: ctx.githubToken!, repo: ctx.repo! };

  // Review the actual DIFF (base...branch) — GitHub's authoritative patch, the
  // same thing a PR shows. Far more reliable than re-reading whole files.
  const base = await deps.getBase(client);
  const diffFiles = await deps.getDiff(client, base, build.branch);
  await ctx.log(
    `Reviewing the diff of ${diffFiles.length} changed file(s) on ${build.branch} (code-review only — not browser-verified).`,
    { files: diffFiles.map((f) => f.filename) }
  );

  // If patches were omitted for everything, include the changed files' contents.
  const extraContents: { path: string; contents: string }[] = [];
  if (diffFiles.length > 0 && diffFiles.every((f) => !f.patch)) {
    for (const f of diffFiles) {
      const contents = await deps.getFileContents(client, f.filename, build.branch);
      if (contents !== null) extraContents.push({ path: f.filename, contents });
    }
  }

  const json = await deps.complete({
    system: REVIEW_SYSTEM,
    user: buildReviewPrompt(brd.acceptanceCriteria, diffFiles, extraContents),
    maxTokens: 2000,
  });

  return interpretReviewResult(json);
}
