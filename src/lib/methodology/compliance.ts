/**
 * Methodology compliance checklist.
 *
 * The methodology catalog declares the artefacts and gates a process pack
 * expects. This module maps those expectations onto the evidence a request
 * actually carries (confirmed discovery, BRD, plan, build, checks, PR,
 * approvals, ...) so the request page can show what is evidenced and what is
 * still missing.
 *
 * Read-only by design: a low score is information for the team, not a pipeline
 * blocker. The result is a pure projection of its inputs, so it is cheap to
 * compute during render and easy to unit-test without a database.
 */

import type { MyLittleBAStage, ResolvedMethodology } from "./catalog";

export type ComplianceStatus = "satisfied" | "missing";

export interface ComplianceArtifactStatus {
  key: string;
  label: string;
  stage: MyLittleBAStage;
  status: ComplianceStatus;
}

export interface ComplianceGateStatus {
  key: string;
  label: string;
  stage: MyLittleBAStage;
  approver: string;
  status: ComplianceStatus;
}

export interface ComplianceResult {
  artifacts: ComplianceArtifactStatus[];
  gates: ComplianceGateStatus[];
  /** Percentage (0–100) of artefacts + gates that are evidenced. */
  score: number;
  satisfiedArtifacts: number;
  totalArtifacts: number;
  satisfiedGates: number;
  totalGates: number;
}

/**
 * The slice of a request that counts as evidence. Kept structural (not tied to
 * the Prisma types) so callers can pass the loaded relations directly and the
 * function stays pure.
 */
export interface ComplianceRequest {
  discoveryState: string;
  brd: { narrative: string; gherkin: string; acceptanceCriteria: string } | null;
  uxCheck: { summary: string } | null;
  impact: { summary: string } | null;
  plan: { summary: string } | null;
  build: { summary: string } | null;
  checks: ReadonlyArray<{ kind: string; passed: boolean }>;
  pullReq: { url: string } | null;
  approvals: ReadonlyArray<{ decision: string }>;
  designPrototypeUrl?: string | null;
}

interface Evidence {
  discoveryConfirmed: boolean;
  brd: boolean;
  ux: boolean;
  designPrototype: boolean;
  impact: boolean;
  plan: boolean;
  build: boolean;
  anyCheck: boolean;
  passingCheck: boolean;
  pullRequest: boolean;
  acceptedApproval: boolean;
  analysis: boolean;
}

function collectEvidence(request: ComplianceRequest): Evidence {
  const checks = request.checks ?? [];
  const designPrototype = Boolean(request.designPrototypeUrl?.trim());
  const brd = Boolean(request.brd);
  const impact = Boolean(request.impact);

  return {
    discoveryConfirmed: request.discoveryState === "confirmed",
    brd,
    ux: Boolean(request.uxCheck) || designPrototype,
    designPrototype,
    impact,
    plan: Boolean(request.plan),
    build: Boolean(request.build),
    anyCheck: checks.length > 0,
    passingCheck: checks.some((check) => check.passed),
    pullRequest: Boolean(request.pullReq),
    acceptedApproval: (request.approvals ?? []).some(
      (approval) => approval.decision.toUpperCase() === "ACCEPTED"
    ),
    analysis: brd || impact,
  };
}

/**
 * Explicit artefact key -> evidence. Only keys whose evidence is more precise
 * than their stage default belong here; everything else falls through to
 * `artifactStageSatisfied`, which keeps new methodology packs covered.
 */
const ARTIFACT_EVIDENCE: Record<string, keyof Evidence> = {
  // Discovery / analysis framing.
  "stakeholder-map": "discoveryConfirmed",
  "stakeholder-analysis": "discoveryConfirmed",
  "business-case": "discoveryConfirmed",
  "problem-statement": "discoveryConfirmed",
  "discovery-evidence": "discoveryConfirmed",
  "job-map": "discoveryConfirmed",
  "empathy-map": "discoveryConfirmed",
  "project-charter": "discoveryConfirmed",
  "agile-ba-approach": "analysis",
  "ba-plan": "plan",
  "solution-scope": "analysis",
  "scope-statement": "analysis",
  "decision-log": "analysis",
  "epic-hypothesis": "analysis",
  hypothesis: "analysis",
  experiment: "analysis",
  "problem-definition": "analysis",
  "outcome-statements": "analysis",
  "point-of-view": "analysis",
  "dmaic-charter": "analysis",
  "measurement-plan": "analysis",
  "root-cause-analysis": "analysis",
  pid: "analysis",
  "architecture-vision": "analysis",
  "business-architecture": "analysis",
  "service-value-chain": "analysis",

  // Requirements.
  "requirements-traceability": "brd",
  "business-rules": "brd",
  "requirements-specification": "brd",
  glossary: "brd",
  "traceability-matrix": "brd",
  "requirements-document": "brd",
  "requirements-structure": "brd",
  "example-map": "brd",
  "feature-file": "brd",

  // UX / design.
  "usability-findings": "ux",
  prototype: "ux",
  "prototype-test": "ux",

  // Plan.
  "change-request": "plan",
  "backlog-ready": "plan",
  "product-backlog": "plan",
  "sprint-goal": "plan",
  "definition-of-ready": "plan",
  "flow-policy": "plan",
  "wip-limits": "plan",
  "service-level-expectation": "plan",
  wsjf: "plan",
  features: "plan",
  "stage-plan": "plan",
  "dependency-map": "plan",
  "requirement-areas": "plan",
  "team-backlog": "plan",
  "opportunity-score": "plan",
  "risk-list": "plan",
  wbs: "plan",
  "risk-register": "plan",
  "test-plan": "plan",
  "sla": "plan",
  "change-enablement": "plan",
  "architecture-roadmap": "plan",

  // Build / QA / release.
  "definition-of-done": "passingCheck",
  "acceptance-tests": "passingCheck",
  "test-conditions": "anyCheck",
  "coverage-matrix": "anyCheck",
  "defect-report": "anyCheck",
  "quality-plan": "anyCheck",
  increment: "pullRequest",
  "cycle-time-report": "pullRequest",
  "pi-objectives": "pullRequest",
  "overall-retrospective": "pullRequest",
  "delivery-evidence": "pullRequest",
  "control-plan": "pullRequest",
  "lessons-log": "pullRequest",
  "incident-review": "pullRequest",
};

/**
 * Explicit gate key -> evidence. Requirements gates deliberately require an
 * ACCEPTED human approval; QA gates require at least one passing check; release
 * gates require a pull request.
 */
const GATE_EVIDENCE: Record<string, keyof Evidence> = {
  // Discovery.
  "context-confirmed": "discoveryConfirmed",
  "business-approval": "discoveryConfirmed",
  "problem-validated": "discoveryConfirmed",
  "discovery-complete": "discoveryConfirmed",
  "job-validated": "discoveryConfirmed",
  "charter-approved": "discoveryConfirmed",

  // Analysis.
  "scope-agreed": "analysis",
  "approach-agreed": "analysis",
  "lean-portfolio": "analysis",
  "definition-approved": "analysis",
  "problem-framed": "analysis",
  "measure-baseline": "analysis",
  initiation: "analysis",
  "scope-baseline": "analysis",

  // Requirements approvals.
  "requirements-approved": "acceptedApproval",
  "requirements-baseline": "acceptedApproval",
  "requirements-accepted": "acceptedApproval",
  "examples-agreed": "acceptedApproval",
  approval: "acceptedApproval",

  // UX.
  "solution-validated": "ux",
  "prototype-tested": "ux",

  // Plan.
  "change-approved": "plan",
  "solution-approval": "plan",
  "backlog-ready": "plan",
  "backlog-refined": "plan",
  ready: "plan",
  "pi-planning": "plan",
  "stage-boundary": "plan",
  "requirement-area-agreed": "plan",
  "outcome-prioritised": "plan",
  "test-strategy-approved": "plan",
  "architecture-review": "plan",

  // QA.
  "traceability-complete": "passingCheck",
  "acceptance-passed": "passingCheck",
  "exit-criteria-met": "passingCheck",

  // Release.
  "sprint-review": "pullRequest",
  "flow-review": "pullRequest",
  "release-approval": "pullRequest",
  "overall-retro": "pullRequest",
  "control-approved": "pullRequest",
  "stage-gate": "pullRequest",
  "service-accepted": "pullRequest",
};

/** Evidence fallback for artefact keys a pack may introduce in future. */
function artifactStageSatisfied(stage: MyLittleBAStage, evidence: Evidence): boolean {
  switch (stage) {
    case "intake":
      // The request itself is the intake evidence.
      return true;
    case "discovery":
      return evidence.discoveryConfirmed;
    case "analysis":
      return evidence.analysis;
    case "requirements":
      return evidence.brd;
    case "ux":
      return evidence.ux;
    case "plan":
      return evidence.plan;
    case "build":
      return evidence.build;
    case "qa":
      return evidence.anyCheck;
    case "release":
      return evidence.pullRequest;
  }
}

/** Evidence fallback for gate keys a pack may introduce in future. */
function gateStageSatisfied(stage: MyLittleBAStage, evidence: Evidence): boolean {
  switch (stage) {
    case "intake":
      // A filed request satisfies the intake gate; nothing earlier is modelled.
      return true;
    case "discovery":
      return evidence.discoveryConfirmed;
    case "analysis":
      return evidence.analysis;
    case "requirements":
      return evidence.acceptedApproval;
    case "ux":
      return evidence.ux;
    case "plan":
      return evidence.plan;
    case "build":
      return evidence.build;
    case "qa":
      return evidence.passingCheck;
    case "release":
      return evidence.pullRequest;
  }
}

function evaluate(
  key: string,
  stage: MyLittleBAStage,
  mapping: Record<string, keyof Evidence>,
  fallback: (stage: MyLittleBAStage, evidence: Evidence) => boolean,
  evidence: Evidence
): ComplianceStatus {
  const evidenceKey = mapping[key];
  const satisfied = evidenceKey ? evidence[evidenceKey] : fallback(stage, evidence);
  return satisfied ? "satisfied" : "missing";
}

export function computeCompliance(
  methodology: ResolvedMethodology,
  request: ComplianceRequest
): ComplianceResult {
  const evidence = collectEvidence(request);

  const artifacts: ComplianceArtifactStatus[] = methodology.artifacts.map((artifact) => ({
    key: artifact.key,
    label: artifact.label,
    stage: artifact.stage,
    status: evaluate(
      artifact.key,
      artifact.stage,
      ARTIFACT_EVIDENCE,
      artifactStageSatisfied,
      evidence
    ),
  }));

  const gates: ComplianceGateStatus[] = methodology.gates.map((gate) => ({
    key: gate.key,
    label: gate.label,
    stage: gate.stage,
    approver: gate.approver,
    status: evaluate(gate.key, gate.stage, GATE_EVIDENCE, gateStageSatisfied, evidence),
  }));

  const satisfiedArtifacts = artifacts.filter((a) => a.status === "satisfied").length;
  const satisfiedGates = gates.filter((g) => g.status === "satisfied").length;
  const totalArtifacts = artifacts.length;
  const totalGates = gates.length;
  const total = totalArtifacts + totalGates;
  const satisfied = satisfiedArtifacts + satisfiedGates;

  return {
    artifacts,
    gates,
    // A pack with nothing to evidence is trivially compliant.
    score: total === 0 ? 100 : Math.round((satisfied / total) * 100),
    satisfiedArtifacts,
    totalArtifacts,
    satisfiedGates,
    totalGates,
  };
}
