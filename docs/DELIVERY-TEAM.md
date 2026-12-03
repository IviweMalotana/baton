# Baton Delivery Team — Multi-Agent Sprint Model

**Status:** architecture and implementation plan  
**Date:** 2026-12-02  
**Related:** [Methodology engine](./METHODOLOGY-ENGINE.md) · [Phase 2 roadmap](./PHASE-2-ROADMAP.md)

## 1. The model

After the BRD is approved, Baton does not jump straight from plan to code. It
runs a small delivery team, the way an ordinary sprint would:

```
Approved BRD
  → Product owner triage (NOW / NEXT / LATER / NO)
  → BA assigns the sprint
  → UX designer + copywriter
  → Frontend engineer + backend engineer + DevOps
  → QA tester
  → Release notes drafter + help articles drafter
  → BA validates each handoff
  → Build, CI, browser QA, PR
```

The BA is the delivery lead. Agents draft; the BA validates and controls
movement.

## 2. Roles

| Role | Ordinary sprint job | Output Baton stores |
| --- | --- | --- |
| Product owner | decide if this is now, next, later or no; value, risk, confidence, dependencies | `ProductDecision` |
| BA | shape the brief, assign work, validate handoffs, start the build | task assignments + validation |
| UX designer | flow, screens, states, components to reuse, accessibility, open questions | `DeliveryTask` role `ux` |
| Copywriter | UI labels, empty/error copy, release-note language, help-article voice | `DeliveryTask` role `copy` |
| Frontend engineer | components, state, responsive behaviour, accessibility, test notes | `DeliveryTask` role `frontend` |
| Backend engineer | data/API, permissions, migrations, failure modes, test notes | `DeliveryTask` role `backend` |
| DevOps engineer | deploy path, env vars, secrets, observability, rollback, runbook | `DeliveryTask` role `devops` |
| QA tester | test plan, edge cases, automation candidates, acceptance traceability | `DeliveryTask` role `qa` |
| Release notes drafter | customer, technical and internal notes | `DeliveryTask` role `release` |
| Help articles drafter | help article title, steps, FAQs, screenshots needed | `DeliveryTask` role `docs` |

The copywriter is deliberately shared: it informs UX copy, release notes and
help articles, but each task has its own audience and acceptance standard.

## 3. Product owner gate

The product owner agent reads:

- the confirmed brief and BRD;
- the methodology stack;
- company assets;
- other open requests if available;
- the current plan.

It returns:

```json
{
  "decision": "NOW | NEXT | LATER | NO",
  "rationale": "short business reason",
  "value": 1,
  "risk": 1,
  "confidence": 1,
  "dependencies": ["..."]
}
```

The BA can:

- accept the decision;
- override it to `NOW` with a note;
- leave it parked.

`startDeliveryBuild` requires a validated `NOW` decision. This prevents the
team from building a feature that the product owner explicitly deferred.

### Portfolio triage

One request at a time answers “should this be built?”. The delivery page adds a
second question: “what should we build first?”.

`RE-TRIAGE PORTFOLIO` sends every open, unaccepted request to the product
owner in one pass and stores `ProductDecision.portfolioRank` (1 = first). Rules:

- accepted decisions are excluded from the batch and re-checked at write time,
  so a BA acceptance is never rewritten;
- the ranking is a recommendation and stays unvalidated until the BA accepts
  each decision;
- the product queue groups by decision (`NOW → NEXT → LATER → NO → REVIEW`) and
  uses the rank to order inside the group;
- without an AI provider the BA still gets a deterministic order — existing
  decisions first, then value, risk and confidence — labelled as such. Nothing
  is invented or approved.

## 4. BA validation gate

Each specialist task starts as `drafted`.

The BA can:

- validate it;
- request changes with a note;
- validate all;
- start the build only when all eight tasks are validated and the product
  decision is accepted as `NOW`.

The pipeline statuses:

```
PLANNING
  → TEAM_PLANNING
  → AWAITING_TEAM_VALIDATION
  → BUILDING
```

No code is written before the BA starts the build.

## 5. Company asset library

The UX and copy agents must not invent a design system or brand voice. They read
strict company assets:

| Kind | Examples |
| --- | --- |
| `prototype` | Figma/prototype URL, old flow |
| `screenshot` | current UI reference |
| `component` | component name, class, anatomy, variants |
| `design-rule` | “cards never nest”, “danger actions use .btn.danger” |
| `copy-rule` | “customer, not user”, banned words, tone |
| `brand` | logo, colours, typography, brand book |
| `document` | policy, domain glossary, research note |
| `other` | anything else that constrains the work |

Assets are company-scoped and only readable by the company. Text-like files can
be uploaded; images should be hosted and linked.

Assets are injected into the relevant prompts only:

- UX: prototype, screenshot, component, design-rule, brand;
- copy: copy-rule, brand, prototype;
- frontend: component, design-rule, brand;
- backend/devops: document/other;
- QA: design-rule, copy-rule, prototype;
- release/docs: copy-rule, brand.

## 6. Live agent activity

`AgentRun` records:

- request id
- role
- status: running | done | error
- current step
- model
- started/finished time
- error

The request page polls `/api/requests/[id]/agent-runs` and shows:

- which agent is working now;
- what it is doing;
- the last few completed/failed agents.

This is operational visibility, not chain-of-thought. Store outcomes and step
labels, never hidden reasoning or secrets.

## 7. Orchestration

`runDeliveryTeam`:

1. ensures a product decision;
2. loads company assets;
3. creates deterministic task briefs for all eight roles;
4. runs each role agent sequentially with the BRD, plan, methodology, writing
   style and relevant assets;
5. writes `DeliveryTask` + `AgentRun` rows;
6. logs a `PipelineEvent` per handoff.

`runAfterApproval`:

- reuses an existing plan;
- creates Jira tickets only on the first delivery-planning run;
- pauses at `AWAITING_TEAM_VALIDATION` until BA validation;
- injects validated task outputs into the builder as `deliveryNotes`;
- proceeds to build, CI, QA, release notes and PR.

## 8. Failure handling

- If an agent call fails, its task stays unvalidated with an error/fallback
  output and the request stays at team review.
- A failed task never counts as validated.
- Jira ticket creation is idempotent by `DeliveryTicket` kind so resuming does
  not file duplicates.
- The build is not allowed to start from a partial team.

## 9. Why this matters commercially

This is the difference between “an AI that writes a BRD” and “an AI delivery
team that behaves like a real sprint”.

It also creates natural paid surfaces:

- product owner prioritisation;
- specialist agent packs;
- company asset library;
- audit/validation evidence;
- live agent activity;
- release and help-doc generation.

## 10. Implementation status

Models:

- `ProductDecision`
- `DeliveryTask`
- `AgentRun`
- `CompanyAsset`

Surfaces:

- `/knowledge` asset library
- request detail product-owner + delivery-team panels
- live agent activity
- BA validation actions

The first version is intentionally scoped to one task per specialist role. Later
versions can add multiple tasks per role, dependencies, estimates, and a proper
sprint board.
