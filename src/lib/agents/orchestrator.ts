import { db } from "../db";
import { decryptSecret } from "../crypto";
import {
  parseMethodologySelection,
  resolveMethodology,
} from "../methodology/catalog";
import { parseWritingStyle, resolveWritingStyle } from "../writing-style";
import type { Request } from "@prisma/client";
import type { RequestStatus } from "../domain";
import type { AgentContext } from "./types";
import { APP_NAME } from "../brand";
import { commitFiles, getBranchSha, type GhClient } from "../github";
import { syncRequirementIndex } from "../requirements/store";
import { runUxCheck } from "./uxCheck";
import { runBrd } from "./brd";
import { runImpactAnalysis, saveImpact, loadImpactDrafts, draftToFile } from "./impact";
import { checkUiConformance, formatConformanceWarnings } from "./uiFixer";
import { runPlanner } from "./planner";
import { runTicketCreation } from "./tickets";
import {
  deliveryNotesFromTasks,
  runDeliveryTeam,
  runProductDecision,
  teamGateStatus,
} from "./deliveryTeam";
import { runBuilder } from "./builder";
import { diagramNotes, runDiagramSuite } from "./diagrams";
import { runPrototype } from "./prototype";
import { runStories } from "./stories";
import { waitForBranchChecks } from "./ci";
import { runAcceptance, runBugFix, runRegression } from "./tester";
import { resolveTestTarget } from "./preview";
import { runPr } from "./pr";
import type { BrdResult, PlanResult, VerificationResult } from "./types";

/**
 * The pipeline runs in two halves with a human-approval gate between them:
 *
 *   Phase 1 (runToApproval):  INTAKE → UX_CHECK → BRD_DRAFTING → AWAITING_APPROVAL
 *   [human accepts / alters the BRD]
 *   Phase 2 (runAfterApproval): PLANNING → TEAM_PLANNING → AWAITING_TEAM_VALIDATION
 *   [human validates the eight specialist handoffs + a NOW product decision]
 *   → BUILDING → TESTING → PR_CREATED → DONE
 *
 * Stages are awaited sequentially and each persists its artifact + an audit
 * event. Any thrown error moves the request to FAILED and is recorded.
 */

async function buildContext(request: Request): Promise<AgentContext> {
  const company = await db.company.findUnique({
    where: { id: request.companyId },
    select: {
      githubDefaultRepo: true,
      appBaseUrl: true,
      previewUrlTemplate: true,
      githubAccessToken: true,
      // Authenticated browser checks. The password is decrypted here and only
      // handed to the browser via AgentContext; it must never be logged.
      appLoginPath: true,
      appTestEmail: true,
      appTestPasswordCipher: true,
      requireBrowserVerification: true,
      methodologyConfig: true,
      writingStyleConfig: true,
      modelRouting: true,
      repos: { select: { fullName: true } },
    },
  });
  // Target the request's chosen repo if it's still connected, else the default.
  const connected = new Set((company?.repos ?? []).map((r) => r.fullName));
  const repo =
    request.repoFullName && connected.has(request.repoFullName)
      ? request.repoFullName
      : company?.githubDefaultRepo ?? null;
  return {
    request,
    repo,
    appBaseUrl: company?.appBaseUrl ?? null,
    previewUrlTemplate: company?.previewUrlTemplate ?? null,
    appLoginPath: company?.appLoginPath ?? null,
    appTestEmail: company?.appTestEmail ?? null,
    appTestPassword: decryptSecret(company?.appTestPasswordCipher),
    requireBrowserVerification: company?.requireBrowserVerification ?? false,
    methodology: resolveMethodology(
      parseMethodologySelection(company?.methodologyConfig)
    ),
    writingStyle: resolveWritingStyle(parseWritingStyle(company?.writingStyleConfig)),
    modelRouting: company?.modelRouting ?? null,
    githubToken: decryptSecret(company?.githubAccessToken),
    log: (message, data) =>
      logEvent(request.id, statusToStage(request.status), message, data),
  };
}

function statusToStage(status: string): string {
  return status.toLowerCase();
}

export async function logEvent(
  requestId: string,
  stage: string,
  message: string,
  data?: unknown,
  level: "info" | "warn" | "error" = "info"
): Promise<void> {
  await db.pipelineEvent.create({
    data: {
      requestId,
      stage,
      level,
      message,
      data: data === undefined ? null : JSON.stringify(data),
    },
  });
}

async function setStatus(requestId: string, status: RequestStatus): Promise<Request> {
  return db.request.update({ where: { id: requestId }, data: { status } });
}

/** Phase 1: intake → UX check → BRD, then pause for human approval. */
export async function runToApproval(requestId: string): Promise<void> {
  let request = await db.request.findUniqueOrThrow({ where: { id: requestId } });

  try {
    // --- UX check ---
    request = await setStatus(requestId, "UX_CHECK");
    let ctx = await buildContext(request);
    await logEvent(requestId, "ux_check", "UX-check agent started.");
    const ux = await runUxCheck(ctx);
    await db.uxCheck.upsert({
      where: { requestId },
      create: {
        requestId,
        classifiedType: ux.classifiedType,
        reproduced: ux.reproduced,
        summary: ux.summary,
        steps: JSON.stringify(ux.steps),
        screenshots: JSON.stringify(ux.screenshots),
      },
      update: {
        classifiedType: ux.classifiedType,
        reproduced: ux.reproduced,
        summary: ux.summary,
        steps: JSON.stringify(ux.steps),
        screenshots: JSON.stringify(ux.screenshots),
      },
    });
    await db.request.update({
      where: { id: requestId },
      data: { type: ux.classifiedType },
    });

    // --- BRD ---
    request = await setStatus(requestId, "BRD_DRAFTING");
    ctx = await buildContext(request);
    await logEvent(requestId, "brd", "BRD agent started.");
    const { getCompanyContext } = await import("../knowledge/context");
    const companyContext = await getCompanyContext(request.companyId);
    const brd = await runBrd(ctx, ux, companyContext);
    await db.brd.upsert({
      where: { requestId },
      create: {
        requestId,
        narrative: brd.narrative,
        gherkin: brd.gherkin,
        acceptanceCriteria: JSON.stringify(brd.acceptanceCriteria),
        devOpsNotes: JSON.stringify(brd.devOpsNotes),
        model: brd.model,
      },
      update: {
        narrative: brd.narrative,
        gherkin: brd.gherkin,
        acceptanceCriteria: JSON.stringify(brd.acceptanceCriteria),
        devOpsNotes: JSON.stringify(brd.devOpsNotes),
        model: brd.model,
        version: { increment: 1 },
      },
    });

    // --- Impact analysis (best-effort; never blocks the approval gate) ---
    await logEvent(requestId, "impact", "Analyzing impact on the requirements corpus.");
    try {
      const impact = await runImpactAnalysis(ctx, brd);
      if (impact) await saveImpact(requestId, impact);
    } catch (err) {
      await logEvent(
        requestId,
        "impact",
        `Impact analysis skipped: ${(err as Error).message}`,
        undefined,
        "warn"
      );
    }

    await setStatus(requestId, "AWAITING_APPROVAL");
    await logEvent(requestId, "approval", "BRD ready — awaiting human decision.");
  } catch (err) {
    await failRequest(requestId, err);
  }
}

/** Phase 2: after approval → plan → team sprint → BA validation → build → test → PR. */
export async function runAfterApproval(requestId: string): Promise<void> {
  let request = await db.request.findUniqueOrThrow({ where: { id: requestId } });
  const brdRow = await db.brd.findUnique({ where: { requestId } });
  if (!brdRow) throw new Error("Cannot run build phase before a BRD exists");
  const brd = {
    narrative: brdRow.narrative,
    gherkin: brdRow.gherkin,
    acceptanceCriteria: JSON.parse(brdRow.acceptanceCriteria) as string[],
    devOpsNotes: JSON.parse(brdRow.devOpsNotes) as string[],
    model: brdRow.model,
  };

  try {
    // --- Planner: reuse the existing plan. Only draft one when none exists, so
    //     resuming after team validation does not re-plan the same work. ---
    request = await setStatus(requestId, "PLANNING");
    let ctx = await buildContext(request);
    const existingPlanRow = await db.plan.findUnique({ where: { requestId } });
    let plan: PlanResult;
    if (existingPlanRow) {
      plan = {
        summary: existingPlanRow.summary,
        steps: JSON.parse(existingPlanRow.steps) as string[],
        files: JSON.parse(existingPlanRow.files) as string[],
      };
      await logEvent(requestId, "planner", "Reusing the existing implementation plan.");
    } else {
      await logEvent(requestId, "planner", "Planner agent started.");
      plan = await runPlanner(ctx, brd);
      await db.plan.upsert({
        where: { requestId },
        create: {
          requestId,
          summary: plan.summary,
          steps: JSON.stringify(plan.steps),
          files: JSON.stringify(plan.files),
        },
        update: {
          summary: plan.summary,
          steps: JSON.stringify(plan.steps),
          files: JSON.stringify(plan.files),
        },
      });
    }

    // --- Delivery-team gate. After approval Baton runs the product owner and
    //     the eight specialists, then stops: no code is written until the BA
    //     has validated every handoff and accepted a NOW product decision. ---
    const teamTasks = await db.deliveryTask.findMany({
      where: { requestId },
      orderBy: { sortOrder: "asc" },
    });

    if (teamTasks.length === 0) {
      request = await setStatus(requestId, "TEAM_PLANNING");
      ctx = await buildContext(request);

      // Jira tickets are filed on the first team-planning run only. This block
      // returns to the BA, so a later resume never re-files them. The ticket
      // agent is additionally idempotent per DeliveryTicket kind.
      try {
        await logEvent(requestId, "tickets", "Filing delivery tickets in Jira.");
        const outcomes = await runTicketCreation(ctx, brd, plan);
        if (outcomes.length > 0) {
          const created = outcomes.filter((o) => o.status === "created").length;
          await logEvent(requestId, "tickets", `Filed ${created}/${outcomes.length} delivery ticket(s).`);
        }
      } catch (err) {
        await logEvent(
          requestId,
          "tickets",
          `Delivery-ticket creation skipped: ${(err as Error).message}`,
          undefined,
          "warn"
        );
      }

      await logEvent(
        requestId,
        "team",
        "Product owner triage and specialist drafting started."
      );
      const tasks = await runDeliveryTeam(ctx, plan, brd);
      const diagrams = await runDiagramSuite(ctx, plan, brd);
      await runPrototype(ctx, plan, brd);
      await runStories(ctx, plan, brd);
      await setStatus(requestId, "AWAITING_TEAM_VALIDATION");
      await logEvent(
        requestId,
        "team",
        `${tasks.length} specialist handoff(s) and ${diagrams.length} diagram(s) ready — waiting for the BA to validate the team before the build.`,
        { roles: tasks.map((t) => t.role) }
      );
      return;
    }

    // Resuming with existing handoffs: validate the gate before building.
    request = await setStatus(requestId, "TEAM_PLANNING");
    ctx = await buildContext(request);
    let decision = await db.productDecision.findUnique({ where: { requestId } });
    if (!decision) {
      // A resumed request must never deadlock on a missing triage row.
      await runProductDecision(ctx, plan, brd);
      decision = await db.productDecision.findUnique({ where: { requestId } });
    }
    const gate = teamGateStatus(teamTasks, decision);

    // Missing tasks (a schema upgrade, legacy rows) and tasks sent back with a
    // change request are re-drafted here, then the request pauses for the BA
    // again. Everything already validated is kept.
    const changed = teamTasks.filter((task) => task.status === "changes");
    if (gate.missingKeys.length > 0 || changed.length > 0) {
      await logEvent(
        requestId,
        "team",
        gate.missingKeys.length > 0
          ? `${gate.missingKeys.length} sprint task(s) still need drafting — re-running the delivery team.`
          : `Re-drafting ${changed.length} handoff(s) after a BA change request.`,
        { missingKeys: gate.missingKeys, redoKeys: changed.map((task) => task.key) }
      );
      const tasks = await runDeliveryTeam(ctx, plan, brd, {
        redoKeys: changed.map((task) => task.key),
      });
      const diagrams = await runDiagramSuite(ctx, plan, brd);
      await runPrototype(ctx, plan, brd);
      await runStories(ctx, plan, brd);
      await setStatus(requestId, "AWAITING_TEAM_VALIDATION");
      await logEvent(
        requestId,
        "team",
        `${tasks.length} specialist handoff(s) and ${diagrams.length} diagram(s) ready — waiting for the BA to validate them before the build.`
      );
      return;
    }

    if (!gate.ready) {
      await setStatus(requestId, "AWAITING_TEAM_VALIDATION");
      await logEvent(requestId, "team", `${gate.reason} The build is blocked until then.`, {
        missingKeys: gate.missingKeys,
        unvalidatedKeys: gate.unvalidatedKeys,
      });
      return;
    }

    // Diagrams belong to the brief; regenerate a missing suite before building.
    let diagrams = await db.diagram.findMany({
      where: { requestId },
      orderBy: { kind: "asc" },
    });
    if (diagrams.length === 0) {
      diagrams = await runDiagramSuite(ctx, plan, brd);
    }
    const prototype = await db.prototype.findUnique({ where: { requestId } });
    if (!prototype) await runPrototype(ctx, plan, brd);
    const storyCount = await db.story.count({ where: { requestId } });
    if (storyCount === 0) await runStories(ctx, plan, brd);

    const deliveryNotes = deliveryNotesFromTasks(teamTasks);
    ctx.diagramNotes = diagramNotes(diagrams);
    await logEvent(requestId, "team", "Delivery team validated — starting the build.", {
      tasks: teamTasks.map((task) => task.key || task.role),
    });

    // --- Builder ---
    request = await setStatus(requestId, "BUILDING");
    ctx = await buildContext(request);
    ctx.deliveryNotes = deliveryNotes;
    await logEvent(requestId, "builder", "Builder agent started.");
    const build = await runBuilder(ctx, plan, brd);
    await db.build.upsert({
      where: { requestId },
      create: { requestId, branch: build.branch, summary: build.summary, diff: build.diff },
      update: { branch: build.branch, summary: build.summary, diff: build.diff },
    });

    // A stub is not a build. Do not continue to acceptance or synthesise a PR:
    // that would report "done" for work that never reached a repository.
    if (build.stubbed) {
      const why = !ctx.repo
        ? "no target repository is configured for this request"
        : !ctx.githubToken
          ? "GitHub is not connected, so no branch or commit can be pushed"
          : "the builder could not produce a real code change";
      return stopFailed(
        requestId,
        "builder",
        `Build blocked: ${why}. No code was written and no pull request exists. ` +
          "Connect GitHub in Integrations and set the repository, then retry."
      );
    }

    // --- Commit approved requirement changes onto the SAME branch, so the PR
    //     carries code + updated Gherkin together (Phase 3). ---
    if (ctx.githubToken && ctx.repo && build.committed) {
      await commitRequirementDrafts(request, ctx, build.branch);
    }

    // --- UI conformance vs. the design system (Phase 4b, non-blocking). Flags
    //     violations into the build summary/PR body; never fails the run. ---
    try {
      const conf = await checkUiConformance(ctx, build);
      if (conf && conf.violations.length > 0) {
        const note = `⚠️ UI conformance: ${formatConformanceWarnings(conf.violations).join("; ")}`;
        build.summary = `${build.summary}\n\n${note}`;
        build.diff = `${build.diff}\n\n${note}`;
        await db.build.update({
          where: { requestId },
          data: { summary: build.summary, diff: build.diff },
        });
      }
    } catch (err) {
      await logEvent(requestId, "ui", `UI conformance check skipped: ${(err as Error).message}`, undefined, "warn");
    }

    // --- Target repo CI: use the branch's own check-runs as executable proof
    //     that the change builds/tests. Repos without CI are not blocked, but
    //     the gap is logged explicitly. ---
    if (ctx.githubToken && ctx.repo && build.committed) {
      try {
        const ci = await waitForBranchChecks({
          client: { token: ctx.githubToken, repo: ctx.repo },
          branch: build.branch,
          log: (message) => logEvent(requestId, "ci", message),
        });
        if (ci.ran) {
          await logEvent(requestId, "ci", ci.summary, { checks: ci.checks }, ci.ok ? "info" : "error");
          if (!ci.ok) return stopFailed(requestId, "ci", ci.summary);
        } else {
          await logEvent(requestId, "ci", ci.summary, undefined, "warn");
        }
      } catch (err) {
        await logEvent(
          requestId,
          "ci",
          `Could not read branch CI checks: ${(err as Error).message}`,
          undefined,
          "warn"
        );
      }
    }

    // --- Verification: acceptance → bug-fix review → regression ---
    // Each is its own stage. Any failing check stops before the PR.
    // Resolve the URL to test against once — a live per-branch preview only,
    // because an unmerged branch is never verified against the production app.
    // With requireBrowserVerification, "no preview" fails closed before the PR.
    const target = await resolveTestTarget(ctx, build.branch, (m) =>
      logEvent(requestId, "verify", m)
    );
    if (target.source !== "none") {
      await logEvent(requestId, "verify", `Verifying against ${target.source}: ${target.url}`);
    } else if (ctx.requireBrowserVerification) {
      // Fail closed BEFORE the PR. An unmerged branch has no preview to drive,
      // and code review is not an acceptable substitute when the company
      // requires browser verification.
      const why = target.reason ?? "no per-branch preview URL is available for this change";
      const failure: VerificationResult = {
        kind: "acceptance",
        passed: false,
        summary:
          `Browser verification is required, but ${why}. ` +
          `Fix the preview setup (or turn off "Require browser verification") and re-run.`,
        output: [
          `FAIL  Browser verification required — ${why}.`,
          "NOTE  Code review cannot substitute while browser verification is required.",
          "NOTE  The production app URL is intentionally not used for an unmerged branch.",
        ],
        screenshots: [],
      };
      await persistCheck(requestId, failure);
      return stopFailed(requestId, "verify", failure.summary);
    } else if (target.reason) {
      // Explicit rather than silent: the run continues on code review only.
      await logEvent(
        requestId,
        "verify",
        `Browser verification unavailable — continuing with code review only (NOT browser-verified). ${target.reason}`,
        undefined,
        "warn"
      );
    }

    request = await setStatus(requestId, "TESTING");
    ctx = await buildContext(request);
    await logEvent(requestId, "acceptance", "Acceptance testing started.");
    const acceptance = await runAcceptance(ctx, build, brd, target.url);
    await persistCheck(requestId, acceptance);
    if (!acceptance.passed) return stopFailed(requestId, "acceptance", acceptance.summary);

    request = await setStatus(requestId, "BUGFIX_REVIEW");
    ctx = await buildContext(request);
    const bugfix = await runBugFix(ctx, target.url);
    if (bugfix) {
      await persistCheck(requestId, bugfix);
      if (!bugfix.passed) return stopFailed(requestId, "bugfix", bugfix.summary);
    }

    request = await setStatus(requestId, "REGRESSION");
    ctx = await buildContext(request);
    const regression = await runRegression(ctx, brd, target.url);
    if (regression) {
      await persistCheck(requestId, regression);
      if (!regression.passed) return stopFailed(requestId, "regression", regression.summary);
    }

    // --- PR ---
    request = await setStatus(requestId, "PR_CREATED");
    ctx = await buildContext(request);
    await logEvent(requestId, "pr", "PR agent started.");
    const pr = await runPr(ctx, build, brd);
    await db.pullRequestRef.upsert({
      where: { requestId },
      create: { requestId, number: pr.number, url: pr.url, title: pr.title },
      update: { number: pr.number, url: pr.url, title: pr.title },
    });

    await setStatus(requestId, "DONE");
    await logEvent(requestId, "pr", "Pull request created — pipeline complete.", { url: pr.url });
  } catch (err) {
    await failRequest(requestId, err);
  }
}

/**
 * Materialize the request's approved requirement drafts as `.feature` files and
 * commit them onto the build branch, then re-sync the index from that branch so
 * search/impact see the updated corpus. Best-effort — a failure here logs but
 * doesn't sink the pipeline (the code change still ships).
 */
async function commitRequirementDrafts(
  request: Request,
  ctx: AgentContext,
  branch: string
): Promise<void> {
  try {
    const drafts = await loadImpactDrafts(request.id);
    if (drafts.length === 0) return;
    const client: GhClient = { token: ctx.githubToken!, repo: ctx.repo! };
    const head = await getBranchSha(client, branch);
    if (!head) return;

    const files = drafts.map(draftToFile);
    await commitFiles(client, {
      branch,
      baseSha: head,
      message: `${APP_NAME}: update requirements corpus (${files.length} feature file(s))`,
      files,
    });
    await logEvent(
      request.id,
      "requirements",
      `Committed ${files.length} requirement change(s) to ${branch}.`,
      { files: files.map((f) => f.path) }
    );

    try {
      await syncRequirementIndex({
        companyId: request.companyId,
        repo: ctx.repo!,
        client,
        ref: branch,
      });
    } catch {
      // index re-sync is non-critical here; it also runs on corpus reseed
    }
  } catch (err) {
    await logEvent(
      request.id,
      "requirements",
      `Could not commit requirement changes: ${(err as Error).message}`,
      undefined,
      "warn"
    );
  }
}

async function persistCheck(requestId: string, r: VerificationResult): Promise<void> {
  const data = {
    passed: r.passed,
    summary: r.summary,
    output: JSON.stringify(r.output),
    screenshots: JSON.stringify(r.screenshots),
  };
  await db.verificationCheck.upsert({
    where: { requestId_kind: { requestId, kind: r.kind } },
    create: { requestId, kind: r.kind, ...data },
    update: data,
  });
  await logEvent(requestId, r.kind, r.summary, { passed: r.passed }, r.passed ? "info" : "warn");
}

async function stopFailed(requestId: string, stage: string, summary: string): Promise<void> {
  await setStatus(requestId, "FAILED");
  await logEvent(requestId, stage, `${summary} Stopping before PR.`, undefined, "error");
}

async function failRequest(requestId: string, err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  await db.request.update({ where: { id: requestId }, data: { status: "FAILED" } });
  await logEvent(requestId, "pipeline", `Stage failed: ${message}`, undefined, "error");
}
