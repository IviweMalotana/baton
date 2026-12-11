# MyLittleBA BA Prompt Library

Prompt templates for BAs using MyLittleBA or any AI assistant. They are starting
points, not authority. Always verify against sources, stakeholders and the real
codebase.

## Rules

- give the model context, constraints and examples;
- ask for questions before assumptions;
- require citations or explicit uncertainty;
- never paste secrets, PII or customer data into a public model;
- keep a human decision owner;
- save the prompt and output as evidence when it changes a requirement.

## Discovery

### Interview plan
```text
Act as a senior BA preparing a stakeholder interview.
Context: [company, product, request, what we know].
Produce:
1. the decision this interview must unlock
2. 8 open questions, ordered
3. 3 follow-up probes for vague answers
4. assumptions I must not silently make
5. what evidence I should ask to see
Ask me for missing context before answering.
```

### Transcript synthesis
```text
Summarise this stakeholder transcript into:
- confirmed facts
- decisions
- open questions
- conflicts or contradictions
- assumptions
- quotes worth keeping
For each item, cite the transcript line or timestamp.
Do not invent requirements.
```

## Analysis

### Current vs future state
```text
Map the current and proposed process for [request].
Use a table: step, actor, system, input, output, pain, change.
Identify handoffs, delays, failure paths and data ownership.
List what must be verified with a human.
```

### Root cause
```text
Run a 5 Whys and a fishbone analysis for [problem].
Separate symptoms from causes.
List evidence needed to confirm each cause.
Propose the smallest experiment that would falsify the leading cause.
```

## Requirements

### Problem framing
```text
Rewrite this request as a problem statement:
[request]
Include: affected user, current behaviour, desired outcome, success measure,
scope boundary, and what is explicitly out of scope.
Flag any solution language that should be removed.
```

### Acceptance criteria critique
```text
Review these acceptance criteria against this rubric:
- observable outcome
- measurable where relevant
- edge/empty/error/permission states
- no implementation detail
- traceable to a requirement
Return a table: criterion, verdict, issue, rewrite.
Do not mark something pass unless the evidence is in the criterion.
```

### Gherkin from rules
```text
Turn these business rules into Gherkin:
[rules]
Use one Feature, concrete examples, and Given/When/Then.
Include boundary and failure scenarios.
List any rule that is ambiguous instead of guessing.
```

### NFR checklist
```text
For this feature, propose non-functional requirements in these categories:
performance, availability, security, privacy, accessibility, observability,
data retention, compliance.
For each: requirement, rationale, how to test, owner.
Mark anything that needs a human decision.
```

## UX

### Flow review
```text
Review this user flow: [flow].
Find missing states: loading, empty, error, permission denied, partial success,
offline, destructive confirmation, recovery.
Suggest the smallest usability test for the riskiest uncertainty.
```

### Usability test plan
```text
Create a usability test plan for [feature].
Include: research question, participant profile, tasks, success criteria,
observation notes template, consent reminder, and how findings will be
prioritised.
```

## Modelling

### Choose a model
```text
Given this decision: [decision], recommend the smallest useful model.
Options: SIPOC, process map, BPMN, use case, activity, sequence, class, ERD, C4.
Explain why, what to omit, and how to validate it with stakeholders.
```

### BPMN critique
```text
Review this BPMN description.
Find: missing start/end events, unbalanced gateways, unclear owners, dead paths,
missing exception flows, and ambiguous labels.
Do not invent lanes or systems that are not stated.
```

## Agile

### Slice a feature
```text
Slice this feature into vertical increments that each deliver user value.
For each slice: outcome, acceptance criteria, dependencies, risk, demo script.
Flag slices that are actually technical tasks, not user value.
```

### Prioritisation
```text
Prioritise these items using WSJF and risk.
Show cost of delay, job size, confidence, and the assumptions behind each score.
Recommend what to defer and what to split.
```

## QA

### Acceptance-to-test map
```text
Map each acceptance criterion to at least one test.
Return: criterion, test level, test idea, data needed, environment, risk.
Flag criteria that cannot be tested and propose a rewrite.
```

### Regression impact
```text
Given this change: [change], identify adjacent flows to regression-test.
Rank by risk and explain the dependency.
Do not claim coverage without naming the test.
```

## Release

### Audience notes
```text
Write three release notes for this change:
- customer: plain language, benefit first
- technical: concise changelog
- internal: risks, QA evidence, rollout notes
Use only facts from the supplied BRD, PR and test evidence.
```

## Meta

### Critique my thinking
```text
Act as a sceptical senior BA reviewer.
Challenge my assumptions, find missing stakeholders, missing states, and
untestable claims.
Ask me questions before giving recommendations.
```

### Create a learning moment
```text
This artefact is weak in [area].
Create a 6-minute learning moment:
- one concept
- one example from this artefact
- one practice task
- one rubric
- one follow-up question
Cite an authoritative resource.
```
