import { completeJson, aiReady, activeModel } from "../ai/text";
import { features } from "../env";
import type { AgentContext, BrdResult, UxCheckResult } from "./types";

/**
 * BRD agent.
 *
 * Turns a request (plus the UX-check finding) into a Business Requirements
 * Document written in a Business-Analyst / UX voice â€” Given/When/Then Gherkin,
 * no dev-heavy jargon â€” and a list of acceptance criteria.
 *
 * Uses the configured AI provider (DeepSeek by default) when a key is set.
 * Falls back to a deterministic template so the pipeline still runs end-to-end
 * without a key.
 */

const SYSTEM = `You are a senior Business Analyst who writes crisp, business-facing requirements.
You write for stakeholders and designers, NOT engineers. Avoid technical/dev jargon
(no mention of functions, endpoints, databases, frameworks). Focus on user-observable
behavior and business value.

You always produce Gherkin using Feature / Scenario / Given / When / Then, phrased in
plain language a non-technical stakeholder can validate.

You also flag any infrastructure or third-party-configuration work this request implies
that a coding agent CANNOT do from within a pull request â€” e.g. changing a Railway or
Vercel environment variable/service/domain, verifying a Resend sending domain, DNS,
rotating a secret, provisioning a new service. Each needs a human or an MCP tool to run
outside the code change. If nothing like that applies, leave the list empty â€” do not
invent infra work for a plain UI/logic change.

Reply with a single JSON object only, matching exactly this shape:
{
  "narrative": string,            // 2-4 short paragraphs, plain language
  "gherkin": string,              // one Feature with 1-3 Scenarios, Given/When/Then
  "acceptanceCriteria": string[], // 3-6 concise, testable, user-facing bullets
  "devOpsNotes": string[]         // infra/third-party work needing a human or MCP tool; [] if none
}`;

export async function runBrd(
  ctx: AgentContext,
  uxCheck: UxCheckResult,
  companyContext = ""
): Promise<BrdResult> {
  const { title, description, type, discoveryBrief, discoveryTranscript } = ctx.request;
  const confirmed = (discoveryBrief || "").trim();
  const transcript = (discoveryTranscript || "").trim().slice(-6000);

  const methodology = ctx.methodology?.promptBlock ?? "(not configured)";
  const writingStyle = ctx.writingStyle?.promptBlock ?? "(not configured)";
  const userPrompt = `Request type: ${type}
Title: ${title}

Company context (how this business works and speaks):
"""
${companyContext.slice(0, 6000) || "(not provided)"}
"""

Team methodology (artefacts, gates and rules this BRD must respect):
"""
${methodology}
"""

Company writing style (apply to every sentence):
"""
${writingStyle}
"""

Stakeholder description:
${description}

Confirmed discovery brief (agreed with the stakeholder before drafting):
${confirmed || "(none - draft from the description alone)"}

Verbatim stakeholder transcript (supporting context, may be empty):
${transcript || "(none)"}

UX-check finding:
${uxCheck.summary}
${uxCheck.reproduced ? "(The issue was reproduced.)" : ""}

Write the BRD as JSON.`;

  if (!features.ai || !aiReady()) {
    await ctx.log("No AI provider key set â€” using deterministic BRD template.");
    return fallbackBrd(ctx, uxCheck);
  }

  try {
    const json = await completeJson({ system: SYSTEM, user: userPrompt, maxTokens: 2000 });
    const result: BrdResult = {
      narrative: String(json.narrative ?? "").trim(),
      gherkin: String(json.gherkin ?? "").trim(),
      acceptanceCriteria: Array.isArray(json.acceptanceCriteria)
        ? json.acceptanceCriteria.map(String)
        : [],
      devOpsNotes: Array.isArray(json.devOpsNotes) ? json.devOpsNotes.map(String) : [],
      model: activeModel(),
    };
    if (!result.narrative || !result.gherkin || result.acceptanceCriteria.length === 0) {
      throw new Error("Model returned an incomplete BRD");
    }
    await ctx.log(`BRD drafted by ${activeModel()}.`, {
      criteria: result.acceptanceCriteria.length,
      devOpsNotes: result.devOpsNotes.length,
    });
    return result;
  } catch (err) {
    await ctx.log(
      `BRD agent fell back to template after model error: ${(err as Error).message}`,
      undefined
    );
    return fallbackBrd(ctx, uxCheck);
  }
}

/** Deterministic BRD so the pipeline is demoable with no API key. */
function fallbackBrd(ctx: AgentContext, uxCheck: UxCheckResult): BrdResult {
  const { title, description } = ctx.request;
  const isBug = uxCheck.classifiedType === "BUG";
  const feature = title.replace(/[\r\n]+/g, " ").slice(0, 80);

  const narrative = isBug
    ? `Stakeholders reported that "${feature}" is not behaving as expected. ${description} This document captures the expected experience so the fix can be validated by a non-technical reviewer.`
    : `Stakeholders would like "${feature}". ${description} This document describes the desired experience in business terms so it can be reviewed and approved before any work begins.`;

  const gherkin = isBug
    ? `Feature: ${feature}\n\n  Scenario: The reported problem no longer occurs\n    Given a user is using the product as described\n    When they follow the steps that previously failed\n    Then the product behaves correctly and the error does not appear`
    : `Feature: ${feature}\n\n  Scenario: The new capability is available to the user\n    Given a user with permission to use this area\n    When they perform the newly requested action\n    Then they see the expected outcome and can complete their goal`;

  const acceptanceCriteria = isBug
    ? [
        "The previously failing flow completes successfully.",
        "No error message or broken state is shown to the user.",
        "The correct result is visible and matches expectations.",
      ]
    : [
        "The requested action is discoverable in the relevant area.",
        "Completing the action produces the expected outcome.",
        "The experience is clear to a first-time user without instructions.",
      ];

  return { narrative, gherkin, acceptanceCriteria, devOpsNotes: [], model: "template-fallback" };
}
