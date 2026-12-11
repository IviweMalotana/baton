/**
 * Methodology process packs.
 *
 * These are executable expectations, not course content: selecting a pack changes
 * the artefacts, gates, terminology and prompt rules MyLittleBA applies to a request.
 * Definitions are intentionally static in v1; custom company packs can move to
 * the database later.
 */

export type MethodologyCategory = "analysis" | "delivery" | "product" | "quality" | "governance";

export type MyLittleBAStage =
  | "intake"
  | "discovery"
  | "analysis"
  | "requirements"
  | "ux"
  | "plan"
  | "build"
  | "qa"
  | "release";

export type MethodologyTier = "core" | "premium";

export interface MethodologyArtifact {
  key: string;
  label: string;
  stage: MyLittleBAStage;
}

export interface MethodologyGate {
  key: string;
  label: string;
  stage: MyLittleBAStage;
  approver: string;
}

export interface MethodologyProfile {
  key: string;
  category: MethodologyCategory;
  name: string;
  version: string;
  tier: MethodologyTier;
  summary: string;
  bestFor: string[];
  artifacts: MethodologyArtifact[];
  gates: MethodologyGate[];
  stageNotes: Partial<Record<MyLittleBAStage, string[]>>;
  promptRules: string[];
  terminology: Record<string, string>;
  qualityChecks: string[];
}

export interface MethodologySelection {
  analysis: string;
  delivery: string;
  product: string;
  quality: string;
  governance: string;
}

export interface ResolvedMethodology {
  selection: MethodologySelection;
  label: string;
  tier: MethodologyTier;
  profiles: MethodologyProfile[];
  artifacts: MethodologyArtifact[];
  gates: MethodologyGate[];
  stageNotes: Record<MyLittleBAStage, string[]>;
  promptBlock: string;
  qualityChecks: string[];
  terminology: Record<string, string>;
}

export const MyLittleBA_STAGES: MyLittleBAStage[] = [
  "intake",
  "discovery",
  "analysis",
  "requirements",
  "ux",
  "plan",
  "build",
  "qa",
  "release",
];

export const DEFAULT_METHODOLOGY: MethodologySelection = {
  analysis: "babok",
  delivery: "scrum",
  product: "leanux",
  quality: "bdd",
  governance: "none",
};

const profileList: MethodologyProfile[] = [
  // --- Analysis -------------------------------------------------------------
  {
    key: "babok",
    category: "analysis",
    name: "IIBA BABOK v3",
    version: "3.0",
    tier: "core",
    summary: "Business-analysis discipline with stakeholder, requirements and traceability practices.",
    bestFor: ["general BA teams", "enterprise analysis", "consultancies"],
    artifacts: [
      { key: "stakeholder-map", label: "Stakeholder map", stage: "discovery" },
      { key: "ba-plan", label: "Business analysis plan", stage: "analysis" },
      { key: "requirements-traceability", label: "Requirements traceability", stage: "requirements" },
      { key: "business-rules", label: "Business rules catalogue", stage: "requirements" },
    ],
    gates: [
      { key: "context-confirmed", label: "Business context confirmed", stage: "discovery", approver: "BA lead" },
      { key: "requirements-approved", label: "Requirements approved", stage: "requirements", approver: "product owner" },
      { key: "traceability-complete", label: "Traceability complete", stage: "qa", approver: "BA lead" },
    ],
    stageNotes: {
      discovery: ["Map stakeholder influence and information needs."],
      analysis: ["Separate current state, future state and assumptions."],
      requirements: ["Give every requirement a stable ID and a trace link."],
    },
    promptRules: [
      "Separate requirements, assumptions, constraints and business rules.",
      "Every requirement needs a stable ID and a verification method.",
      "Flag missing stakeholder or traceability evidence.",
    ],
    terminology: { requirement: "requirement", epic: "initiative", acceptance: "acceptance criterion" },
    qualityChecks: ["stakeholder coverage", "orphan requirements", "untestable criteria"],
  },
  {
    key: "ireb",
    category: "analysis",
    name: "IREB CPRE",
    version: "1.0",
    tier: "premium",
    summary: "Requirements engineering with explicit structure, IDs and traceability.",
    bestFor: ["regulated delivery", "outsourced development", "complex requirements"],
    artifacts: [
      { key: "requirements-specification", label: "Requirements specification", stage: "requirements" },
      { key: "glossary", label: "Domain glossary", stage: "requirements" },
      { key: "traceability-matrix", label: "Traceability matrix", stage: "requirements" },
      { key: "change-request", label: "Change request", stage: "plan" },
    ],
    gates: [
      { key: "requirements-baseline", label: "Requirements baseline", stage: "requirements", approver: "BA lead" },
      { key: "change-approved", label: "Change approved", stage: "plan", approver: "product owner" },
    ],
    stageNotes: {
      discovery: ["Capture source, decision and assumption for each answer."],
      requirements: ["Use unique requirement IDs and explicit verification criteria."],
      qa: ["Map every acceptance criterion to at least one test."],
    },
    promptRules: [
      "Use requirement IDs and trace links.",
      "Separate functional requirements, quality requirements and constraints.",
      "Do not mark a requirement complete without a verification method.",
    ],
    terminology: { requirement: "requirement", epic: "requirement set", acceptance: "acceptance criterion" },
    qualityChecks: ["orphan requirements", "untestable criteria", "glossary coverage"],
  },
  {
    key: "bcs",
    category: "analysis",
    name: "BCS Business Analysis",
    version: "1.0",
    tier: "premium",
    summary: "Business-focused analysis with a clear business case and stakeholder view.",
    bestFor: ["UK public sector", "business change", "consulting"],
    artifacts: [
      { key: "business-case", label: "Business case", stage: "discovery" },
      { key: "stakeholder-analysis", label: "Stakeholder analysis", stage: "discovery" },
      { key: "requirements-document", label: "Requirements document", stage: "requirements" },
    ],
    gates: [
      { key: "business-approval", label: "Business approval", stage: "discovery", approver: "business sponsor" },
      { key: "solution-approval", label: "Solution approval", stage: "plan", approver: "product owner" },
    ],
    stageNotes: {
      discovery: ["Tie the request to a business outcome and sponsor."],
      requirements: ["Keep business language ahead of solution detail."],
    },
    promptRules: ["State the business outcome before the solution.", "Name the sponsor and affected stakeholders."],
    terminology: { requirement: "business requirement", epic: "business change", acceptance: "acceptance criterion" },
    qualityChecks: ["business outcome", "sponsor identified", "scope boundary"],
  },
  {
    key: "iqbba",
    category: "analysis",
    name: "IQBBA",
    version: "1.0",
    tier: "premium",
    summary: "Business-analysis planning and solution-scope discipline.",
    bestFor: ["formal BA functions", "certification-aligned teams"],
    artifacts: [
      { key: "ba-plan", label: "Business analysis plan", stage: "analysis" },
      { key: "solution-scope", label: "Solution scope", stage: "analysis" },
      { key: "requirements-structure", label: "Requirements structure", stage: "requirements" },
    ],
    gates: [
      { key: "scope-agreed", label: "Solution scope agreed", stage: "analysis", approver: "BA lead" },
      { key: "requirements-accepted", label: "Requirements accepted", stage: "requirements", approver: "product owner" },
    ],
    stageNotes: {
      analysis: ["Explicitly separate solution scope from project scope."],
      requirements: ["Group requirements by business area and type."],
    },
    promptRules: ["State what is in and out of solution scope.", "Group requirements by business area."],
    terminology: { requirement: "requirement", epic: "solution area", acceptance: "acceptance criterion" },
    qualityChecks: ["scope boundary", "requirements grouping", "acceptance coverage"],
  },

  {
    key: "agileba",
    category: "analysis",
    name: "APMG AgileBA",
    version: "1.0",
    tier: "premium",
    summary: "Business analysis tailored to agile delivery and incremental value.",
    bestFor: ["agile BA teams", "product delivery", "APMG-aligned organisations"],
    artifacts: [
      { key: "agile-ba-approach", label: "Agile BA approach", stage: "analysis" },
      { key: "stakeholder-map", label: "Stakeholder map", stage: "discovery" },
      { key: "backlog-ready", label: "Backlog-ready requirements", stage: "plan" },
    ],
    gates: [
      { key: "approach-agreed", label: "Agile BA approach agreed", stage: "analysis", approver: "BA lead" },
      { key: "backlog-ready", label: "Backlog ready", stage: "plan", approver: "product owner" },
    ],
    stageNotes: {
      analysis: ["Tailor analysis depth to the sprint horizon."],
      plan: ["Keep requirements just enough for the next increment."],
    },
    promptRules: ["Separate just-enough analysis from detailed specification.", "Keep requirements ready for backlog refinement."],
    terminology: { requirement: "backlog item", epic: "epic", acceptance: "acceptance criterion" },
    qualityChecks: ["agile BA approach", "backlog readiness", "stakeholder coverage"],
  },

  // --- Delivery -------------------------------------------------------------
  {
    key: "scrum",
    category: "delivery",
    name: "Scrum",
    version: "2020",
    tier: "core",
    summary: "Empirical delivery with a product backlog, sprint goal and definition of done.",
    bestFor: ["product teams", "iterative delivery", "fast feedback"],
    artifacts: [
      { key: "product-backlog", label: "Product backlog", stage: "plan" },
      { key: "sprint-goal", label: "Sprint goal", stage: "plan" },
      { key: "definition-of-ready", label: "Definition of ready", stage: "plan" },
      { key: "definition-of-done", label: "Definition of done", stage: "qa" },
      { key: "increment", label: "Working increment", stage: "release" },
    ],
    gates: [
      { key: "backlog-refined", label: "Backlog refined", stage: "plan", approver: "product owner" },
      { key: "sprint-review", label: "Sprint review", stage: "release", approver: "stakeholders" },
    ],
    stageNotes: {
      plan: ["Slice by user value; keep a single sprint goal."],
      qa: ["Apply the definition of done before review."],
      release: ["Demo the increment and capture stakeholder feedback."],
    },
    promptRules: ["Use Scrum terms: product backlog, sprint goal, increment, definition of done."],
    terminology: { requirement: "product backlog item", epic: "epic", acceptance: "acceptance criterion" },
    qualityChecks: ["definition of ready", "definition of done", "sprint goal"],
  },
  {
    key: "kanban",
    category: "delivery",
    name: "Kanban",
    version: "1.0",
    tier: "core",
    summary: "Flow-based delivery with explicit policies, WIP limits and cycle-time measures.",
    bestFor: ["support/ops", "continuous flow", "maintenance teams"],
    artifacts: [
      { key: "flow-policy", label: "Flow policy", stage: "plan" },
      { key: "wip-limits", label: "WIP limits", stage: "plan" },
      { key: "service-level-expectation", label: "Service-level expectation", stage: "plan" },
      { key: "cycle-time-report", label: "Cycle-time report", stage: "release" },
    ],
    gates: [
      { key: "ready", label: "Ready for flow", stage: "plan", approver: "flow manager" },
      { key: "flow-review", label: "Flow review", stage: "release", approver: "team" },
    ],
    stageNotes: {
      plan: ["Make the work item small enough to flow; state the explicit policy."],
      qa: ["Measure lead time and blocked time."],
    },
    promptRules: ["Use flow language: work item, policy, WIP, cycle time, service level."],
    terminology: { requirement: "work item", epic: "initiative", acceptance: "acceptance criterion" },
    qualityChecks: ["flow policy", "WIP limit", "cycle-time evidence"],
  },
  {
    key: "safe",
    category: "delivery",
    name: "SAFe",
    version: "6.0",
    tier: "premium",
    summary: "Scaled delivery with epics, WSJF, features, enablers and PI objectives.",
    bestFor: ["large organisations", "multiple teams", "portfolio delivery"],
    artifacts: [
      { key: "epic-hypothesis", label: "Epic hypothesis", stage: "analysis" },
      { key: "wsjf", label: "WSJF score", stage: "plan" },
      { key: "features", label: "Features", stage: "plan" },
      { key: "pi-objectives", label: "PI objectives", stage: "release" },
    ],
    gates: [
      { key: "lean-portfolio", label: "Lean portfolio approval", stage: "analysis", approver: "portfolio" },
      { key: "pi-planning", label: "PI planning", stage: "plan", approver: "release train" },
    ],
    stageNotes: {
      analysis: ["Write an epic hypothesis with leading and lagging indicators."],
      plan: ["Score WSJF and define features/enablers."],
      release: ["Report PI objectives and inspect/adapt."],
    },
    promptRules: ["Use SAFe terms: epic, feature, enabler, WSJF, PI objective, ART."],
    terminology: { requirement: "feature", epic: "epic", acceptance: "acceptance criterion" },
    qualityChecks: ["epic hypothesis", "WSJF", "PI objective"],
  },
  {
    key: "hybrid",
    category: "delivery",
    name: "Hybrid / stage-gate",
    version: "1.0",
    tier: "core",
    summary: "Pragmatic blend of iterative delivery and explicit stage gates.",
    bestFor: ["regulated teams", "vendor delivery", "mixed portfolios"],
    artifacts: [
      { key: "stage-plan", label: "Stage plan", stage: "plan" },
      { key: "decision-log", label: "Decision log", stage: "analysis" },
      { key: "dependency-map", label: "Dependency map", stage: "plan" },
    ],
    gates: [
      { key: "stage-boundary", label: "Stage boundary", stage: "plan", approver: "sponsor" },
      { key: "release-approval", label: "Release approval", stage: "release", approver: "business owner" },
    ],
    stageNotes: {
      plan: ["Make stage boundaries and dependencies explicit."],
      release: ["Record the release approval and rollback plan."],
    },
    promptRules: ["Mark stage boundaries, decision owners and dependencies."],
    terminology: { requirement: "requirement", epic: "workstream", acceptance: "acceptance criterion" },
    qualityChecks: ["stage plan", "decision log", "dependency map"],
  },

  {
    key: "less",
    category: "delivery",
    name: "LeSS",
    version: "1.0",
    tier: "premium",
    summary: "Large-scale Scrum with one product backlog and multiple teams.",
    bestFor: ["multi-team products", "scaling without a heavy framework"],
    artifacts: [
      { key: "requirement-areas", label: "Requirement areas", stage: "plan" },
      { key: "team-backlog", label: "Team backlog", stage: "plan" },
      { key: "overall-retrospective", label: "Overall retrospective", stage: "release" },
    ],
    gates: [
      { key: "requirement-area-agreed", label: "Requirement areas agreed", stage: "plan", approver: "product owner" },
      { key: "overall-retro", label: "Overall retrospective", stage: "release", approver: "teams" },
    ],
    stageNotes: {
      plan: ["Keep one product backlog; split by requirement area, not by team silo."],
      release: ["Run a cross-team retrospective."],
    },
    promptRules: ["Use LeSS terms: requirement area, team backlog, overall retrospective."],
    terminology: { requirement: "backlog item", epic: "requirement area", acceptance: "acceptance criterion" },
    qualityChecks: ["requirement areas", "one product backlog", "cross-team retro"],
  },

  // --- Product --------------------------------------------------------------
  {
    key: "leanux",
    category: "product",
    name: "Lean UX",
    version: "1.0",
    tier: "core",
    summary: "Hypothesis-driven product work with experiments and usability evidence.",
    bestFor: ["startups", "discovery-heavy teams", "new products"],
    artifacts: [
      { key: "problem-statement", label: "Problem statement", stage: "discovery" },
      { key: "hypothesis", label: "Hypothesis", stage: "analysis" },
      { key: "experiment", label: "Experiment plan", stage: "analysis" },
      { key: "usability-findings", label: "Usability findings", stage: "ux" },
    ],
    gates: [
      { key: "problem-validated", label: "Problem validated", stage: "discovery", approver: "product" },
      { key: "solution-validated", label: "Solution validated", stage: "ux", approver: "product" },
    ],
    stageNotes: {
      discovery: ["State the problem and the riskiest assumption."],
      analysis: ["Define the experiment and success signal."],
      ux: ["Capture usability evidence, not opinions."],
    },
    promptRules: ["Separate problem, assumption, hypothesis, experiment and outcome."],
    terminology: { requirement: "hypothesis", epic: "opportunity", acceptance: "success signal" },
    qualityChecks: ["problem statement", "testable hypothesis", "experiment evidence"],
  },
  {
    key: "double-diamond",
    category: "product",
    name: "Double Diamond",
    version: "1.0",
    tier: "core",
    summary: "Discover, define, develop and deliver with explicit divergence and convergence.",
    bestFor: ["service design", "public sector", "complex user problems"],
    artifacts: [
      { key: "discovery-evidence", label: "Discovery evidence", stage: "discovery" },
      { key: "problem-definition", label: "Problem definition", stage: "analysis" },
      { key: "prototype", label: "Prototype", stage: "ux" },
      { key: "delivery-evidence", label: "Delivery evidence", stage: "release" },
    ],
    gates: [
      { key: "discovery-complete", label: "Discovery complete", stage: "discovery", approver: "design lead" },
      { key: "definition-approved", label: "Definition approved", stage: "analysis", approver: "product" },
    ],
    stageNotes: {
      discovery: ["Diverge before converging; record what was ruled out."],
      ux: ["Prototype the riskiest interaction."],
    },
    promptRules: ["Separate discovery, definition, development and delivery."],
    terminology: { requirement: "user need", epic: "opportunity", acceptance: "success measure" },
    qualityChecks: ["discovery evidence", "problem definition", "prototype"],
  },
  {
    key: "jtbd",
    category: "product",
    name: "Jobs to be Done",
    version: "1.0",
    tier: "core",
    summary: "Outcome-first framing around the job the user is trying to complete.",
    bestFor: ["product strategy", "positioning", "feature prioritisation"],
    artifacts: [
      { key: "job-map", label: "Job map", stage: "discovery" },
      { key: "outcome-statements", label: "Outcome statements", stage: "analysis" },
      { key: "opportunity-score", label: "Opportunity score", stage: "plan" },
    ],
    gates: [
      { key: "job-validated", label: "Job validated", stage: "discovery", approver: "product" },
      { key: "outcome-prioritised", label: "Outcomes prioritised", stage: "plan", approver: "product" },
    ],
    stageNotes: {
      discovery: ["Describe the job, not the solution."],
      plan: ["Rank outcomes by importance and satisfaction."],
    },
    promptRules: ["Frame requirements as desired outcomes, not features."],
    terminology: { requirement: "desired outcome", epic: "job", acceptance: "outcome measure" },
    qualityChecks: ["job statement", "outcome statement", "opportunity score"],
  },

  {
    key: "design-thinking",
    category: "product",
    name: "Design Thinking",
    version: "1.0",
    tier: "premium",
    summary: "Empathy, definition, ideation, prototyping and testing.",
    bestFor: ["service design", "innovation", "human-centred discovery"],
    artifacts: [
      { key: "empathy-map", label: "Empathy map", stage: "discovery" },
      { key: "point-of-view", label: "Point of view", stage: "analysis" },
      { key: "prototype-test", label: "Prototype test", stage: "ux" },
    ],
    gates: [
      { key: "problem-framed", label: "Problem framed", stage: "analysis", approver: "design lead" },
      { key: "prototype-tested", label: "Prototype tested", stage: "ux", approver: "product" },
    ],
    stageNotes: {
      discovery: ["Build empathy with observed behaviour, not assumptions."],
      ux: ["Test a prototype with real users before committing."],
    },
    promptRules: ["Separate empathy, problem framing, ideation, prototype and test."],
    terminology: { requirement: "user need", epic: "opportunity", acceptance: "test observation" },
    qualityChecks: ["empathy evidence", "point of view", "prototype test"],
  },

  // --- Quality --------------------------------------------------------------
  {
    key: "bdd",
    category: "quality",
    name: "BDD / Example Mapping",
    version: "1.0",
    tier: "core",
    summary: "Shared examples and Gherkin scenarios that drive acceptance.",
    bestFor: ["agile teams", "three amigos", "behaviour clarity"],
    artifacts: [
      { key: "example-map", label: "Example map", stage: "requirements" },
      { key: "feature-file", label: "Feature file", stage: "requirements" },
      { key: "acceptance-tests", label: "Acceptance tests", stage: "qa" },
    ],
    gates: [
      { key: "examples-agreed", label: "Examples agreed", stage: "requirements", approver: "three amigos" },
      { key: "acceptance-passed", label: "Acceptance passed", stage: "qa", approver: "QA" },
    ],
    stageNotes: {
      requirements: ["Use concrete examples before writing Gherkin."],
      qa: ["Run the scenarios, not just the build."],
    },
    promptRules: ["Write Gherkin with concrete examples and edge cases."],
    terminology: { requirement: "scenario", epic: "feature", acceptance: "Then step" },
    qualityChecks: ["example map", "scenario coverage", "acceptance evidence"],
  },
  {
    key: "istqb",
    category: "quality",
    name: "ISTQB",
    version: "1.0",
    tier: "premium",
    summary: "Structured test strategy, conditions, coverage and exit criteria.",
    bestFor: ["formal QA", "regulated delivery", "test governance"],
    artifacts: [
      { key: "test-plan", label: "Test plan", stage: "plan" },
      { key: "test-conditions", label: "Test conditions", stage: "qa" },
      { key: "coverage-matrix", label: "Coverage matrix", stage: "qa" },
      { key: "defect-report", label: "Defect report", stage: "qa" },
    ],
    gates: [
      { key: "test-strategy-approved", label: "Test strategy approved", stage: "plan", approver: "QA lead" },
      { key: "exit-criteria-met", label: "Exit criteria met", stage: "qa", approver: "QA lead" },
    ],
    stageNotes: {
      plan: ["Define test levels, environments, data and exit criteria."],
      qa: ["Record coverage and defect evidence."],
    },
    promptRules: ["Use ISTQB terms: test condition, coverage, exit criteria, defect."],
    terminology: { requirement: "test basis", epic: "test project", acceptance: "exit criterion" },
    qualityChecks: ["test plan", "coverage", "exit criteria"],
  },

  {
    key: "six-sigma",
    category: "quality",
    name: "Six Sigma / DMAIC",
    version: "1.0",
    tier: "premium",
    summary: "Define, measure, analyse, improve and control process quality.",
    bestFor: ["operations", "process improvement", "defect reduction"],
    artifacts: [
      { key: "dmaic-charter", label: "DMAIC charter", stage: "analysis" },
      { key: "measurement-plan", label: "Measurement plan", stage: "analysis" },
      { key: "root-cause-analysis", label: "Root-cause analysis", stage: "analysis" },
      { key: "control-plan", label: "Control plan", stage: "release" },
    ],
    gates: [
      { key: "measure-baseline", label: "Measurement baseline", stage: "analysis", approver: "process owner" },
      { key: "control-approved", label: "Control plan approved", stage: "release", approver: "quality lead" },
    ],
    stageNotes: {
      analysis: ["Define the metric and baseline before proposing a fix."],
      release: ["Hand over a control plan, not just a change."],
    },
    promptRules: ["Use DMAIC terms: define, measure, analyse, improve, control."],
    terminology: { requirement: "CTQ", epic: "improvement project", acceptance: "control metric" },
    qualityChecks: ["baseline metric", "root cause", "control plan"],
  },

  // --- Governance -----------------------------------------------------------
  {
    key: "none",
    category: "governance",
    name: "Lightweight",
    version: "1.0",
    tier: "core",
    summary: "Minimum viable governance: decisions, risks and one human approval.",
    bestFor: ["small teams", "startups", "low-risk delivery"],
    artifacts: [
      { key: "decision-log", label: "Decision log", stage: "analysis" },
      { key: "risk-list", label: "Risk list", stage: "plan" },
    ],
    gates: [{ key: "approval", label: "Human approval", stage: "requirements", approver: "request owner" }],
    stageNotes: {
      requirements: ["Record decisions and assumptions; one human approves."],
    },
    promptRules: ["Keep governance lightweight; record decisions and risks."],
    terminology: { requirement: "requirement", epic: "initiative", acceptance: "acceptance criterion" },
    qualityChecks: ["decision log", "risk list"],
  },
  {
    key: "pmbok",
    category: "governance",
    name: "PMBOK",
    version: "7.0",
    tier: "premium",
    summary: "Charter, scope, WBS, risk and stage-gate governance.",
    bestFor: ["fixed-scope projects", "PMO environments", "enterprise delivery"],
    artifacts: [
      { key: "project-charter", label: "Project charter", stage: "intake" },
      { key: "scope-statement", label: "Scope statement", stage: "analysis" },
      { key: "wbs", label: "Work breakdown structure", stage: "plan" },
      { key: "risk-register", label: "Risk register", stage: "plan" },
      { key: "quality-plan", label: "Quality plan", stage: "qa" },
    ],
    gates: [
      { key: "charter-approved", label: "Charter approved", stage: "intake", approver: "sponsor" },
      { key: "scope-baseline", label: "Scope baseline", stage: "analysis", approver: "sponsor" },
      { key: "stage-gate", label: "Stage gate", stage: "release", approver: "PMO" },
    ],
    stageNotes: {
      intake: ["Create a charter with outcome, sponsor and constraints."],
      analysis: ["Baseline scope, assumptions and exclusions."],
      plan: ["Decompose scope with a WBS and risk register."],
    },
    promptRules: ["Use PMBOK terms: charter, scope baseline, WBS, risk register, stage gate."],
    terminology: { requirement: "scope item", epic: "project", acceptance: "acceptance criterion" },
    qualityChecks: ["charter", "scope baseline", "WBS", "risk register"],
  },
  {
    key: "prince2",
    category: "governance",
    name: "PRINCE2",
    version: "2023",
    tier: "premium",
    summary: "Business case, PID, stage plans, risk and lessons through controlled stages.",
    bestFor: ["UK public sector", "vendor governance", "formal stage control"],
    artifacts: [
      { key: "business-case", label: "Business case", stage: "intake" },
      { key: "pid", label: "Project initiation documentation", stage: "analysis" },
      { key: "stage-plan", label: "Stage plan", stage: "plan" },
      { key: "risk-register", label: "Risk register", stage: "plan" },
      { key: "lessons-log", label: "Lessons log", stage: "release" },
    ],
    gates: [
      { key: "initiation", label: "Initiation approval", stage: "analysis", approver: "project board" },
      { key: "stage-boundary", label: "Stage boundary", stage: "release", approver: "project board" },
    ],
    stageNotes: {
      intake: ["State the business case and tolerances."],
      analysis: ["Create the PID and stage plan."],
      release: ["Capture lessons and stage-end evidence."],
    },
    promptRules: ["Use PRINCE2 terms: business case, PID, stage plan, tolerances, lessons."],
    terminology: { requirement: "requirement", epic: "project", acceptance: "acceptance criterion" },
    qualityChecks: ["business case", "PID", "stage plan", "lessons log"],
  },
  {
    key: "togaf",
    category: "governance",
    name: "TOGAF",
    version: "10",
    tier: "premium",
    summary: "Architecture vision, business architecture and roadmap governance.",
    bestFor: ["enterprise architecture", "transformation", "platform strategy"],
    artifacts: [
      { key: "architecture-vision", label: "Architecture vision", stage: "analysis" },
      { key: "business-architecture", label: "Business architecture", stage: "analysis" },
      { key: "architecture-roadmap", label: "Architecture roadmap", stage: "plan" },
    ],
    gates: [
      { key: "architecture-review", label: "Architecture review", stage: "plan", approver: "architecture board" },
    ],
    stageNotes: {
      analysis: ["Connect the change to the architecture vision and principles."],
      plan: ["Record the roadmap and transition states."],
    },
    promptRules: ["Use TOGAF terms: architecture vision, business architecture, roadmap, transition."],
    terminology: { requirement: "architecture requirement", epic: "work package", acceptance: "architecture conformance" },
    qualityChecks: ["architecture vision", "roadmap", "conformance"],
  },
  {
    key: "itil",
    category: "governance",
    name: "ITIL 4",
    version: "4.0",
    tier: "premium",
    summary: "Service value, change enablement and incident/Problem practice.",
    bestFor: ["IT operations", "service management", "support teams"],
    artifacts: [
      { key: "service-value-chain", label: "Service value chain", stage: "analysis" },
      { key: "sla", label: "Service level agreement", stage: "plan" },
      { key: "change-enablement", label: "Change enablement record", stage: "plan" },
      { key: "incident-review", label: "Incident/problem review", stage: "release" },
    ],
    gates: [
      { key: "change-approved", label: "Change enablement approval", stage: "plan", approver: "change authority" },
      { key: "service-accepted", label: "Service accepted", stage: "release", approver: "service owner" },
    ],
    stageNotes: {
      analysis: ["Map the change to the service value chain."],
      release: ["Record the service transition and support impact."],
    },
    promptRules: ["Use ITIL terms: service value chain, change enablement, incident, problem, SLA."],
    terminology: { requirement: "service requirement", epic: "change", acceptance: "service level" },
    qualityChecks: ["service impact", "change record", "support readiness"],
  },
];

export const METHODOLOGY_PROFILES: Record<string, MethodologyProfile> = Object.fromEntries(
  profileList.map((profile) => [profile.key, profile])
);

export const METHODOLOGY_GROUP_ORDER: MethodologyCategory[] = [
  "analysis",
  "delivery",
  "product",
  "quality",
  "governance",
];

export const METHODOLOGY_GROUPS = METHODOLOGY_GROUP_ORDER.map((category) => ({
  category,
  label:
    category === "analysis"
      ? "Analysis framework"
      : category === "delivery"
        ? "Delivery framework"
        : category === "product"
          ? "Product / UX framework"
          : category === "quality"
            ? "Quality framework"
            : "Governance framework",
  profiles: profileList.filter((profile) => profile.category === category),
}));

const defaultsByCategory = (category: MethodologyCategory): string => {
  const profile = METHODOLOGY_PROFILES[DEFAULT_METHODOLOGY[category]];
  return profile?.key ?? profileList.find((p) => p.category === category)?.key ?? "";
};

/** Validate a selection; unknown keys fall back to the category default. */
export function normalizeMethodologySelection(input: unknown): MethodologySelection {
  const raw = typeof input === "string" ? safeParse(input) : input;
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const selection = { ...DEFAULT_METHODOLOGY };
  for (const category of METHODOLOGY_GROUP_ORDER) {
    const candidate = typeof record[category] === "string" ? String(record[category]) : "";
    const profile = METHODOLOGY_PROFILES[candidate];
    selection[category] =
      profile && profile.category === category ? profile.key : defaultsByCategory(category);
  }
  return selection;
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

export function parseMethodologySelection(json: string | null | undefined): MethodologySelection {
  return normalizeMethodologySelection(json ?? {});
}

export function isValidMethodologySelection(input: unknown): boolean {
  const parsed = typeof input === "string" ? safeParse(input) : input;
  if (!parsed || typeof parsed !== "object") return false;
  const record = parsed as Record<string, unknown>;
  for (const category of METHODOLOGY_GROUP_ORDER) {
    const value = record[category];
    if (typeof value !== "string") return false;
    const profile = METHODOLOGY_PROFILES[value];
    if (!profile || profile.category !== category) return false;
  }
  return true;
}

const STAGE_LABELS: Record<MyLittleBAStage, string> = {
  intake: "Request intake",
  discovery: "Discovery",
  analysis: "Analysis",
  requirements: "Requirements",
  ux: "UX / design",
  plan: "Plan",
  build: "Build",
  qa: "QA",
  release: "Release",
};

export function resolveMethodology(input: unknown): ResolvedMethodology {
  const selection = normalizeMethodologySelection(input);
  const profiles = METHODOLOGY_GROUP_ORDER.map((category) => METHODOLOGY_PROFILES[selection[category]])
    .filter(Boolean);

  const artifacts = uniqueBy(profiles.flatMap((profile) => profile.artifacts), (item) => item.key);
  const gates = uniqueBy(profiles.flatMap((profile) => profile.gates), (item) => item.key);
  const qualityChecks = Array.from(new Set(profiles.flatMap((profile) => profile.qualityChecks)));
  const terminology = Object.assign({}, ...profiles.map((profile) => profile.terminology));
  const stageNotes = Object.fromEntries(
    MyLittleBA_STAGES.map((stage) => [
      stage,
      profiles.flatMap((profile) => profile.stageNotes[stage] ?? []),
    ])
  ) as Record<MyLittleBAStage, string[]>;

  const label = profiles.map((profile) => profile.name).join(" + ");
  const tier: MethodologyTier = profiles.some((profile) => profile.tier === "premium")
    ? "premium"
    : "core";

  const promptBlock = [
    `Methodology stack: ${label}.`,
    `Required artefacts: ${artifacts.map((a) => a.label).join("; ") || "none"}.`,
    `Required gates: ${gates.map((g) => `${g.label} (${g.approver})`).join("; ") || "none"}.`,
    "Rules:",
    ...profiles.flatMap((profile) => profile.promptRules).map((rule) => `- ${rule}`),
    `Quality checks: ${qualityChecks.join("; ")}.`,
  ].join("\n");

  return {
    selection,
    label,
    tier,
    profiles,
    artifacts,
    gates,
    stageNotes,
    promptBlock,
    qualityChecks,
    terminology,
  };
}

export function stageLabel(stage: MyLittleBAStage): string {
  return STAGE_LABELS[stage];
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
