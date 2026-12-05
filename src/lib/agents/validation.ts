import { db } from "../db";
import { decryptSecret } from "../crypto";
import { canDriveBrowser, runScenario } from "./browserAgent";

/**
 * Playwright validation runs.
 *
 * A run is one attempt at proving a story's acceptance criteria against a URL.
 * "before" runs against the baseline and "after" against the changed
 * environment; the pair is what proves the requested change. Baton plans the
 * browser steps with the model and executes them with playwright-core, so no
 * code from the repository is executed.
 */

export function buildValidationScenario(input: {
  title: string;
  acceptance: string[];
  rules?: { given?: string; when?: string; then?: string }[];
}): string {
  const parts = [
    `Verify this behaviour in the running app: ${input.title}.`,
    input.acceptance.length ? `Acceptance: ${input.acceptance.join("; ")}.` : "",
    ...(input.rules ?? [])
      .map((rule) =>
        [rule.given, rule.when, rule.then].filter(Boolean).join(" ")
          ? `Given ${rule.given ?? ""} when ${rule.when ?? ""} then ${rule.then ?? ""}.`
          : ""
      )
      .filter(Boolean),
    "Report pass only if the app actually shows the described behaviour.",
  ];
  return parts.filter(Boolean).join(" ");
}

export type ValidationVerdict = "validated" | "no-change" | "failed" | "pending" | "not-run";

export function validationVerdict(
  before: string | null | undefined,
  after: string | null | undefined
): { verdict: ValidationVerdict; text: string; tone: "ok" | "bug" | "role" } {
  if (!after) return { verdict: "not-run", text: "No after-run yet", tone: "role" };
  if (after === "queued" || after === "running") {
    return { verdict: "pending", text: "After-run in progress", tone: "role" };
  }
  if (after !== "passed") {
    return { verdict: "failed", text: "After-run did not pass", tone: "bug" };
  }
  if (before === "failed") {
    return { verdict: "validated", text: "Change validated — failed before, passes after", tone: "ok" };
  }
  if (before === "passed") {
    return { verdict: "no-change", text: "Passed before too — this run proves no change", tone: "bug" };
  }
  return { verdict: "validated", text: "After-run passes; no baseline was captured", tone: "ok" };
}

export async function runValidationRun(runId: string): Promise<string> {
  const run = await db.validationRun.findUnique({
    where: { id: runId },
    include: { request: { select: { id: true, companyId: true, title: true } } },
  });
  if (!run) return "missing";
  if (run.status !== "queued") return "skipped";

  await db.validationRun.update({
    where: { id: run.id },
    data: { status: "running", startedAt: new Date() },
  });

  const company = await db.company.findUnique({
    where: { id: run.companyId },
    select: { appLoginPath: true, appTestEmail: true, appTestPasswordCipher: true },
  });

  const password = company?.appTestPasswordCipher
    ? decryptSecret(company.appTestPasswordCipher)
    : null;
  const auth =
    company?.appTestEmail && password
      ? {
          loginPath: company.appLoginPath ?? "/login",
          email: company.appTestEmail,
          password,
        }
      : undefined;

  if (!canDriveBrowser()) {
    await finish(run.id, run.requestId, run.phase, {
      status: "error",
      detail: "An AI provider is required to plan the Playwright steps.",
    });
    return "no-ai";
  }

  const result = await runScenario(
    run.url,
    run.scenario,
    run.requestId,
    `validation-${run.phase}-${Date.now()}`,
    auth
  );

  const status = result.infraFailure ? "error" : result.passed ? "passed" : "failed";
  await db.validationRun.update({
    where: { id: run.id },
    data: {
      status,
      detail: result.detail,
      steps: JSON.stringify(result.steps),
      consoleErrors: JSON.stringify(result.consoleErrors),
      screenshot: result.screenshot,
      infraFailure: Boolean(result.infraFailure),
      finishedAt: new Date(),
    },
  });

  await db.pipelineEvent.create({
    data: {
      requestId: run.requestId,
      stage: "validation",
      level: status === "passed" ? "info" : status === "failed" ? "warn" : "error",
      message: `${run.phase === "before" ? "Before" : "After"} validation ${status} on ${run.url}: ${result.detail}`,
      data: JSON.stringify({ runId: run.id, phase: run.phase, status }),
    },
  });

  return status;
}

async function finish(
  runId: string,
  requestId: string,
  phase: string,
  data: { status: string; detail: string }
): Promise<void> {
  await db.validationRun.update({
    where: { id: runId },
    data: { ...data, finishedAt: new Date() },
  });
  await db.pipelineEvent.create({
    data: {
      requestId,
      stage: "validation",
      level: "error",
      message: `${phase} validation could not run: ${data.detail}`,
      data: JSON.stringify({ runId, phase }),
    },
  });
}
