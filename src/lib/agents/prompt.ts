import { db } from "../db";
import { aiReady, pickModel, runAgentText } from "../ai/providers";
import { features } from "../env";
import { roleLabel } from "./deliveryTeam";

/**
 * Prompt-started agent runs.
 *
 * Every agent selection is a prompt: the BA writes what they want, optionally
 * attached to a request, and the selected specialist answers with a deliverable.
 * The run is stored so it appears in the agent's history and the activity feed.
 */

const ROLE_INSTRUCTIONS: Record<string, string> = {
  ba: "You are a senior business analyst. Produce a precise, reviewable BA deliverable: requirements, rules, assumptions, open questions and next steps. No small talk.",
  product: "You are a product owner. Decide and prioritise, with a short business rationale and the trade-offs. No small talk.",
  ux: "You are a UX designer. Describe flow, screens, states, components to reuse and accessibility. No small talk.",
  copy: "You are a copywriter. Provide the exact UI, release or help copy, with alternatives where useful. No small talk.",
  frontend: "You are a frontend engineer preparing work, not writing code. List components, state, edge cases, accessibility and tests. No small talk.",
  backend: "You are a backend engineer preparing work, not writing code. Cover data, API contracts, permissions, migrations and failure modes. No small talk.",
  devops: "You are a DevOps engineer preparing work. Cover deploy path, env vars, observability, rollback and human steps. No small talk.",
  qa: "You are a QA tester. Produce test conditions, positive and negative cases, edge cases, traceability and Playwright checks. No small talk.",
  release: "You are a release notes drafter. Write customer, technical and internal notes. No small talk.",
  docs: "You are a help-article drafter. Write the article, steps, FAQs and what to screenshot. No small talk.",
  impact: "You are a requirements impact analyst. Identify affected artefacts and downstream changes. No small talk.",
  questions: "You are a business analyst surfacing missing information. Ask only the questions that block the work. No small talk.",
};

export async function runPromptRun(runId: string): Promise<string> {
  const run = await db.promptRun.findUnique({
    where: { id: runId },
    include: {
      request: {
        select: {
          id: true,
          title: true,
          description: true,
          discoveryBrief: true,
          brd: { select: { narrative: true, acceptanceCriteria: true } },
        },
      },
    },
  });
  if (!run) return "missing";
  if (run.status !== "queued") return "skipped";

  await db.promptRun.update({
    where: { id: run.id },
    data: { status: "running" },
  });

  const label = roleLabel(run.role);
  const model = pickModel(run.role as never, null).model;

  if (!features.ai || !aiReady()) {
    await finish(run.id, run.requestId, "error", "", "fallback", "No AI provider is configured.");
    return "no-ai";
  }

  const context = run.request
    ? [
        `Request: ${run.request.title}`,
        run.request.description,
        run.request.discoveryBrief?.trim() ? `Confirmed brief:\n${run.request.discoveryBrief.trim()}` : "",
        run.request.brd?.narrative ? `Approved BRD:\n${run.request.brd.narrative}` : "",
        run.request.brd
          ? `Acceptance criteria:\n${(JSON.parse(run.request.brd.acceptanceCriteria) as string[])
              .map((criterion, index) => `${index + 1}. ${criterion}`)
              .join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "No request is attached; answer from the prompt alone and say what context is missing.";

  try {
    const output = (
      await runAgentText({
        role: run.role as never,
        routing: null,
        req: {
          system: `${ROLE_INSTRUCTIONS[run.role] ?? `You are the ${label}. Produce a reviewable deliverable for a business analyst.`}\n\nReply in markdown. Do not claim approval; the BA approves.`,
          user: `${context}\n\nWhat the BA asked for:\n${run.prompt}`,
          maxTokens: 2200,
        },
      })
    ).trim();

    if (!output) throw new Error("the model returned an empty answer");
    await finish(run.id, run.requestId, "done", output, model, null);
    return "done";
  } catch (err) {
    const message = (err as Error).message;
    await finish(run.id, run.requestId, "error", "", "fallback", message);
    return "error";
  }
}

async function finish(
  runId: string,
  requestId: string | null,
  status: "done" | "error",
  output: string,
  model: string,
  error: string | null
): Promise<void> {
  await db.promptRun.update({
    where: { id: runId },
    data: { status, output, model, error, finishedAt: new Date() },
  });
  if (requestId) {
    await db.pipelineEvent.create({
      data: {
        requestId,
        stage: "prompt",
        level: status === "done" ? "info" : "warn",
        message:
          status === "done"
            ? "Prompt run completed."
            : `Prompt run failed: ${error ?? "unknown error"}`,
        data: JSON.stringify({ runId }),
      },
    });
  }
}
