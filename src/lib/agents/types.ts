import type { Request } from "@prisma/client";
import type { RequestType } from "../domain";
import type { ResolvedMethodology } from "../methodology/catalog";
import type { ResolvedWritingStyle } from "../writing-style";

/**
 * Every agent stage receives the request it operates on plus a logger to append
 * to the pipeline audit trail, and returns a structured result the orchestrator
 * persists. Keeping this uniform is what lets us swap a stub for a real
 * implementation (Playwright, a real builder, etc.) without touching the
 * orchestrator.
 */
export interface AgentContext {
  request: Request;
  /** Company GitHub repo the pipeline targets, if connected. */
  repo?: string | null;
  /** Base URL of the company's running app, for the UX-check browser pass. */
  appBaseUrl?: string | null;
  /** Per-branch preview URL template, e.g. "https://app-{branch}.up.railway.app". */
  previewUrlTemplate?: string | null;
  /** Path of the app's sign-in page ("/login" by default when unset). */
  appLoginPath?: string | null;
  /** Test-account email for authenticated browser checks. Never a secret. */
  appTestEmail?: string | null;
  /**
   * Decrypted test-account password, supplied by `buildContext` only. Treat it
   * as a secret: never log it, persist it, or send it to an LLM. Browser
   * helpers fill it directly into the page.
   */
  appTestPassword?: string | null;
  /**
   * When true, a missing or failed browser verification blocks the PR; code
   * review is never accepted as a substitute. When false, code-review-only
   * verification is allowed but must be labelled as not browser-verified.
   */
  requireBrowserVerification?: boolean;
  /** Company's stored GitHub OAuth token, for the PR agent. */
  githubToken?: string | null;
  /** Selected BABOK/IREB/PMBOK/Scrum/BDD/etc. process blueprint. */
  methodology?: ResolvedMethodology;
  /** Company tone, person, length, terms and sample voice. */
  writingStyle?: ResolvedWritingStyle;
  /** What the repo/Jira baseline learned about this team; injected into prompts. */
  baseline?: string;
  /** JSON `Company.modelRouting`, so role-based agents can pick their model. */
  modelRouting?: string | null;
  /**
   * BA-validated specialist handoffs (UX, copy, frontend, backend, DevOps, QA,
   * release, docs) compiled into one block for the builder prompt. Only set
   * once the delivery-team gate has passed.
   */
  deliveryNotes?: string;
  /** Mermaid diagrams for the approved brief (process, BPMN, state, arch, impact). */
  diagramNotes?: string;
  log: (message: string, data?: unknown) => Promise<void>;
}

export interface UxCheckResult {
  classifiedType: Exclude<RequestType, "UNKNOWN">;
  reproduced: boolean;
  summary: string;
  steps: string[];
  screenshots: string[];
}

export interface BrdResult {
  narrative: string;
  gherkin: string;
  acceptanceCriteria: string[];
  /**
   * Plain-language notes naming infra/third-party work the automated build
   * pipeline cannot do itself — deploy config, env vars, DNS, Railway/Vercel/
   * Resend changes, secrets, etc. — and so needs a human or an MCP tool.
   * Empty when the request has no such implications.
   */
  devOpsNotes: string[];
  model: string;
}

export interface PlanResult {
  summary: string;
  steps: string[];
  files: string[];
}

export interface BuildResult {
  branch: string;
  summary: string;
  diff: string;
  /** True when real code changes were committed to the branch on GitHub. */
  committed: boolean;
  /** True when this is a stub: no code was written to a repository. */
  stubbed?: boolean;
  /** Paths the builder changed/created (empty in the stub path). */
  filesChanged: string[];
}

export type VerificationKind = "acceptance" | "bugfix" | "regression";

export interface VerificationResult {
  kind: VerificationKind;
  passed: boolean;
  summary: string;
  output: string[];
  screenshots: string[];
}

export interface PrResult {
  number: number | null;
  url: string;
  title: string;
}
