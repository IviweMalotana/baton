/**
 * Coding-agent abstraction.
 *
 * The build stage hands an accepted ticket's requirements, Gherkin, build
 * context, and target files to a coding backend. The default backend is the
 * provider-agnostic builder in `src/lib/agents/builder.ts` (DeepSeek by
 * default); routing lets a future dedicated coding backend slot in without
 * touching the orchestrator.
 */

import type { AgentContext, BuildResult, PlanResult, BrdResult } from "../agents/types";
import { runBuilder } from "../agents/builder";

export interface BuildContext {
  ctx: AgentContext;
  brd: BrdResult;
  plan: PlanResult;
  /** Snapshot of the files the coding agent is allowed to read/change. */
  files?: string[];
  constraints?: string[];
}

export interface CodingAgentProvider {
  name: string;
  build(ctx: BuildContext): Promise<BuildResult>;
}

const deepseekBuilder: CodingAgentProvider = {
  name: "deepseek-builder",
  async build({ ctx, brd, plan }) {
    return runBuilder(ctx, plan, brd);
  },
};

const providers: Record<string, CodingAgentProvider> = {
  "deepseek-builder": deepseekBuilder,
  default: deepseekBuilder,
};

/**
 * Resolve a coding-agent provider by name. Falls back to the default when
 * the requested one isn't registered yet.
 */
export function getCodingAgent(name?: string | null): CodingAgentProvider {
  if (name && providers[name]) return providers[name];
  return deepseekBuilder;
}
