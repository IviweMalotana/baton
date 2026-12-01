import { completeJson } from "../ai/text";
import { browserAuthFromContext, reproduceInBrowser } from "./browser";
import { canDriveBrowser, runScenario } from "./browserAgent";
import type { AgentContext, BrdResult } from "./types";

/**
 * The verification agents that run after a build, each driving a real browser
 * against the running app (signed in with the company's test account when one
 * is configured):
 *
 *  - acceptanceTest   — performs the approved acceptance criteria as human
 *                       actions (click/type/assert) and checks each one.
 *  - bugFixReview     — for bugs, re-runs the original reproduction and
 *                       confirms the failure is gone.
 *  - regressionSweep  — exercises core/adjacent flows and flags NEW errors.
 *
 * `infraFailure` distinguishes "the browser couldn't run / couldn't sign in"
 * from "the scenario ran and the expected behaviour was absent". The tester
 * uses that distinction to decide whether code review may be used as a (clearly
 * labelled) fallback.
 */

export interface CheckReport {
  label: string;
  passed: boolean;
  lines: string[];
  screenshots: string[];
  /** True only when no scenario produced a real assertion — all failures were infra. */
  infraFailure: boolean;
}

const MAX_ACCEPTANCE = 5;
const MAX_REGRESSION = 3;

/** Perform each acceptance criterion as real browser actions. */
export async function acceptanceTest(
  ctx: AgentContext,
  brd: BrdResult,
  url: string
): Promise<CheckReport> {
  const criteria = brd.acceptanceCriteria.slice(0, MAX_ACCEPTANCE);
  const auth = browserAuthFromContext(ctx);
  const lines: string[] = [];
  const screenshots: string[] = [];
  let allPassed = true;
  let sawAssertionFailure = false;
  let sawInfraFailure = false;

  for (let i = 0; i < criteria.length; i++) {
    const scenario = `${criteria[i]}\n\nContext (Gherkin):\n${brd.gherkin}`;
    const r = await runScenario(url, scenario, ctx.request.id, `acceptance-${i + 1}`, auth);
    allPassed = allPassed && r.passed;
    if (!r.passed) {
      if (r.infraFailure) sawInfraFailure = true;
      else sawAssertionFailure = true;
    }
    lines.push(`${r.passed ? "PASS" : "FAIL"}  ${criteria[i]} — ${r.detail}`);
    if (r.screenshot) screenshots.push(r.screenshot);
  }

  const passed = allPassed && criteria.length > 0;
  return {
    label: "Acceptance (browser UX)",
    passed,
    lines,
    screenshots,
    // Only an all-infra failure is a true infra failure. One real assertion
    // failure means the browser did run and the behaviour was wrong.
    infraFailure: !passed && !sawAssertionFailure && sawInfraFailure,
  };
}

/**
 * Build the post-fix replay scenario. The final assertion states the CORRECT
 * expected behaviour, so a pass means the reported flow now works and a fail
 * means the bug is still present.
 */
function buildBugFixScenario(ctx: AgentContext): string {
  return `Re-run the reported bug against the fixed build and decide whether it is gone.

Title: ${ctx.request.title}
Description: ${ctx.request.description}

Perform the user actions the report describes, then assert the CORRECT expected
behaviour (what the user should see when the product works). If the expected
behaviour is absent, the scenario must fail — the reported bug is still present.`;
}

/** Re-run the reported reproduction; a bug is "fixed" if the replays pass. */
export async function bugFixReview(ctx: AgentContext, url: string): Promise<CheckReport> {
  const auth = browserAuthFromContext(ctx);
  let replayInfraFailure = false;

  // Prefer a real replay of the reported flow. The passive signal scan below
  // only proves the page loads cleanly; it cannot prove the specific bug is
  // fixed, so use it only when the executor itself is unavailable.
  if (canDriveBrowser()) {
    const replay = await runScenario(
      url,
      buildBugFixScenario(ctx),
      `${ctx.request.id}-fixcheck`,
      "bugfix",
      auth
    );
    if (!replay.infraFailure) {
      const lines = [
        `${replay.passed ? "PASS" : "FAIL"}  Reported bug replay — ${replay.detail}`,
        ...replay.steps.map((step) => `      ${step}`),
      ];
      return {
        label: "Bug fix verification (browser replay)",
        passed: replay.passed,
        lines,
        screenshots: replay.screenshot ? [replay.screenshot] : [],
        infraFailure: false,
      };
    }
    replayInfraFailure = true;
    await ctx.log(
      `Bug-fix replay could not run (${replay.detail}); falling back to a page signal scan.`,
      { infraFailure: true, steps: replay.steps }
    );
  }

  const obs = await reproduceInBrowser(url, `${ctx.request.id}-fixcheck`, auth);
  const signals: string[] = [];
  if (obs.status !== null && obs.status >= 400) signals.push(`HTTP ${obs.status}`);
  if (obs.consoleErrors.length) signals.push(`${obs.consoleErrors.length} console error(s)`);
  if (obs.pageErrors.length) signals.push(`${obs.pageErrors.length} page error(s)`);
  if (obs.errorTextFound) signals.push("error text on page");

  const passed = obs.error ? false : signals.length === 0;
  const line = obs.error
    ? `FAIL  Could not verify — ${obs.error}`
    : passed
      ? `PASS  The reported failure no longer reproduces at ${url}.`
      : `FAIL  Failure signals still present: ${signals.join(", ")}.`;

  return {
    label: "Bug fix verification",
    passed,
    lines: [line],
    screenshots: obs.screenshotWebPath ? [obs.screenshotWebPath] : [],
    // A browser/transport error means we never observed the page. If the
    // report-specific replay could not run and the passive scan saw no failure,
    // this is still NOT proof the bug is fixed — keep it as an infra failure so
    // a required-browser policy fails closed.
    infraFailure: Boolean(obs.error) || (replayInfraFailure && signals.length === 0),
  };
}

/** Ask the configured model for a few adjacent/core flows, then check they still work. */
export async function regressionSweep(
  ctx: AgentContext,
  brd: BrdResult,
  url: string
): Promise<CheckReport> {
  const auth = browserAuthFromContext(ctx);
  let scenarios: string[] = [];
  try {
    const json = await completeJson({
      system: `You propose short regression checks: core or adjacent user flows that should
STILL work after an unrelated change, to catch breakage. Each is one plain
sentence a tester can perform in a browser. Reply JSON: { "scenarios": string[] } (max 3).`,
      user: `The change being made:\n${ctx.request.title} — ${ctx.request.description}\n\nAcceptance criteria:\n${brd.acceptanceCriteria.join(
        "\n"
      )}\n\nPropose up to 3 regression checks for flows that should remain unaffected.`,
      maxTokens: 500,
    });
    scenarios = Array.isArray(json.scenarios)
      ? (json.scenarios as unknown[]).map(String).slice(0, MAX_REGRESSION)
      : [];
  } catch {
    scenarios = ["Load the home page and main navigation; nothing should error."];
  }
  if (scenarios.length === 0) {
    scenarios = ["Load the home page and main navigation; nothing should error."];
  }

  const lines: string[] = [];
  const screenshots: string[] = [];
  let allPassed = true;
  let sawAssertionFailure = false;
  let sawInfraFailure = false;
  for (let i = 0; i < scenarios.length; i++) {
    const r = await runScenario(url, scenarios[i], ctx.request.id, `regression-${i + 1}`, auth);
    allPassed = allPassed && r.passed;
    if (!r.passed) {
      if (r.infraFailure) sawInfraFailure = true;
      else sawAssertionFailure = true;
    }
    lines.push(`${r.passed ? "PASS" : "FAIL"}  ${scenarios[i]} — ${r.detail}`);
    if (r.screenshot) screenshots.push(r.screenshot);
  }

  return {
    label: "Regression (browser UX)",
    passed: allPassed,
    lines,
    screenshots,
    infraFailure: !allPassed && !sawAssertionFailure && sawInfraFailure,
  };
}
