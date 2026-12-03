import type { RequestStatus } from "./domain";

/** Ordered pipeline steps for the progress UI, mapped to request statuses. */
export const PIPELINE_STEPS: { key: string; label: string; status: RequestStatus }[] = [
  { key: "discovery", label: "Discovery", status: "DISCOVERY" },
  { key: "ux", label: "UX check", status: "UX_CHECK" },
  { key: "brd", label: "BRD", status: "BRD_DRAFTING" },
  { key: "approval", label: "Approval", status: "AWAITING_APPROVAL" },
  { key: "plan", label: "Plan", status: "PLANNING" },
  { key: "team", label: "Team", status: "TEAM_PLANNING" },
  { key: "build", label: "Build", status: "BUILDING" },
  { key: "acceptance", label: "Acceptance", status: "TESTING" },
  { key: "bugfix", label: "Bug fix", status: "BUGFIX_REVIEW" },
  { key: "regression", label: "Regression", status: "REGRESSION" },
  { key: "pr", label: "PR", status: "PR_CREATED" },
];

const ORDER: RequestStatus[] = [
  "INTAKE",
  "DISCOVERY",
  "UX_CHECK",
  "BRD_DRAFTING",
  "AWAITING_APPROVAL",
  "PLANNING",
  "TEAM_PLANNING",
  "AWAITING_TEAM_VALIDATION",
  "BUILDING",
  "TESTING",
  "BUGFIX_REVIEW",
  "REGRESSION",
  "PR_CREATED",
  "DONE",
];

export function stepState(
  stepStatus: RequestStatus,
  current: string
): "done" | "active" | "failed" | "todo" {
  if (current === "FAILED") {
    // Everything up to where it failed is done; we can't know exactly, so mark
    // the current stage failed and earlier ones done heuristically.
    return "todo";
  }
  if (current === "REJECTED") return "todo";
  const stepIdx = ORDER.indexOf(stepStatus);
  const curIdx = ORDER.indexOf(current as RequestStatus);
  if (curIdx > stepIdx) return "done";
  if (curIdx === stepIdx) return "active";
  return "todo";
}

/** True while the background worker is actively moving the request forward. */
export function isActive(status: string): boolean {
  return [
    "INTAKE",
    "UX_CHECK",
    "BRD_DRAFTING",
    "ANALYSIS",
    "REQUIREMENTS_DRAFT",
    "BUILD_READY",
    "DESIGN_UX",
    "PLANNING",
    "TEAM_PLANNING",
    "BUILDING",
    "TESTING",
    "QA",
    "BUGFIX_REVIEW",
    "REGRESSION",
    "VERIFICATION",
    "PR_CREATED",
  ].includes(status);
}

/** One plain-language sentence describing what's happening at this status. */
export function statusExplainer(status: string): string {
  const map: Record<string, string> = {
    DISCOVERY: "Interviewing the stakeholder until the brief is confirmed.",
    INTAKE: "Just filed — queued to start.",
    ANALYSIS: "Analysing the request, the code and the existing requirements.",
    QUESTIONS: "Blocked on answers the BA cannot infer. Needs you.",
    REQUIREMENTS_DRAFT: "Writing the business requirements and acceptance criteria.",
    AWAITING_ACCEPTANCE: "Waiting for a human to accept the requirements.",
    ACCEPTED: "Requirements accepted — preparing the build.",
    BUILD_READY: "Requirements and context are ready for the build.",
    DESIGN_UX: "Working through the UX and prototype.",
    UX_CHECK: "Investigating the request against the app and code.",
    BRD_DRAFTING: "Writing the business requirements and acceptance criteria.",
    AWAITING_APPROVAL: "Waiting for a human to approve, alter, or reject the BRD.",
    PLANNING: "Planning the implementation.",
    TEAM_PLANNING: "Product, UX, copy, engineering, DevOps and QA are preparing their sprint work.",
    AWAITING_TEAM_VALIDATION: "Waiting for the BA to validate the specialist handoffs.",
    BUILDING: "Writing the code change on a branch.",
    TESTING: "Verifying the change against the acceptance criteria.",
    QA: "Running acceptance checks against the real app.",
    BUGFIX_REVIEW: "Re-checking that the reported bug is fixed.",
    REGRESSION: "Running a regression sweep.",
    VERIFICATION: "Confirming the evidence before the pull request.",
    PR_CREATED: "Opening the pull request.",
    DONE: "Done — a pull request is open for review.",
    REJECTED: "Rejected at the approval gate — no code was touched.",
    FAILED: "A stage failed — open it to see why and retry.",
  };
  return map[status] ?? "";
}

/** True when the request is blocked on a person (needs an answer or a decision). */
export function needsAttention(status: string): boolean {
  return (
    status === "DISCOVERY" ||
    status === "AWAITING_APPROVAL" ||
    status === "AWAITING_ACCEPTANCE" ||
    status === "AWAITING_TEAM_VALIDATION" ||
    status === "QUESTIONS" ||
    status === "FAILED"
  );
}

export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    DISCOVERY: "Discovery",
    INTAKE: "Intake",
    ANALYSIS: "Analysis",
    QUESTIONS: "Questions",
    REQUIREMENTS_DRAFT: "Drafting requirements",
    AWAITING_ACCEPTANCE: "Awaiting acceptance",
    ACCEPTED: "Accepted",
    BUILD_READY: "Build ready",
    DESIGN_UX: "Design",
    UX_CHECK: "UX check",
    BRD_DRAFTING: "Drafting BRD",
    AWAITING_APPROVAL: "Awaiting approval",
    PLANNING: "Planning",
    TEAM_PLANNING: "Team planning",
    AWAITING_TEAM_VALIDATION: "Team review",
    BUILDING: "Building",
    TESTING: "Acceptance testing",
    QA: "QA",
    BUGFIX_REVIEW: "Bug-fix review",
    REGRESSION: "Regression",
    VERIFICATION: "Verification",
    PR_CREATED: "PR created",
    DONE: "Done",
    REJECTED: "Rejected",
    FAILED: "Failed",
  };
  return map[status] ?? status;
}
