# SPEC: make MyLittleBA a BA assistant first, and keep delivery plus Playwright verification

> **
Historical design spec.
** 
This is the rationale for the BA-assistant shape, now implemented. Behaviour details may lag the code; AGENTS.md wins.


**Status:** draft for implementation
**Repo:** MyLittleBA
**Relation to other docs:** extends `docs/PRODUCT-SPEC.md` sections 12 (Requirements), 14 (Traceability), 15 (Impact) and 23 (Verification gate). The build and QA sections (17 to 23) stay as they are, with the additions listed in section 6.

**Read first:** the delivery-team gate is already built and must not be re-implemented. `runDeliveryTeam`, `teamGateStatus`, `ProductDecision`, `DeliveryTask`, the `AWAITING_TEAM_VALIDATION` status and `DeliveryTeamPanel` all exist. `startDeliveryBuild` and `runAfterApproval` both evaluate the team gate server-side. This spec builds on that gate; it does not replace it.

---

## 1. Why

MyLittleBA is an AI senior BA. The value is the requirement: elicited, written down, agreed with the people who asked, and traceable into what actually shipped.

The delivery half is now strong. After the BRD is accepted, MyLittleBA runs a product triage and eight specialist handoffs, parks at `AWAITING_TEAM_VALIDATION`, and refuses to write code until the BA validates every handoff and accepts a `NOW` decision. Playwright then proves the change in the branch preview.

The BA half is the weaker half. A requirement has no identity of its own. One BRD row per request means an alteration overwrites the text it replaced. The requirement corpus is a read-only browser. Impact analysis can silently not run. Stakeholders can comment but nobody records who must sign off, and a requirement that changes after acceptance has no path except a new request.

This spec fixes the BA half and leaves the delivery half alone.

## 2. What exists today

| Area | Reality | Where |
|---|---|---|
| Pipeline | `runToApproval` (UX check, BRD, impact), then `runAfterApproval` (plan, tickets, team gate, build, CI, acceptance, bugfix, regression, PR) | `src/lib/agents/orchestrator.ts` |
| Team gate | Product decision plus eight specialist handoffs must all be validated before the builder runs; the request parks at `AWAITING_TEAM_VALIDATION` | `src/lib/agents/deliveryTeam.ts`, `orchestrator.ts`, `src/app/actions/delivery-team.ts` |
| Gate UI | `DeliveryTeamPanel` is mounted on `/requests/[id]`, with per-task validation, dependency order, blockers and a start-build action | `src/components/DeliveryTeamPanel.tsx` |
| Approval | `decideBrd` writes an `Approval` row and enqueues `after_approval`, which starts team planning and then parks | `src/app/actions/requests.ts` (`decideBrd`) |
| Approval re-check | `runAfterApproval` does not re-read the latest `Approval`; it only checks that a `Brd` exists | `orchestrator.ts` (start of `runAfterApproval`) |
| Statuses | `ACCEPTED` and `BUILD_READY` are declared and labelled but never set; the request jumps `AWAITING_APPROVAL` to `TEAM_PLANNING` | `src/lib/domain.ts`, `src/lib/pipeline-view.ts` |
| Requirement corpus | `RequirementDoc` with `reqId`, `category`, `status`, `version`, `body`, `filePath`; `/requirements` is read-only | `prisma/schema.prisma`, `src/app/(app)/requirements/page.tsx` |
| BRD history | One `Brd` row per request; `ALTERED` increments `version` and overwrites narrative and Gherkin in place | `prisma/schema.prisma`, `decideBrd` |
| Impact | `RequirementImpact` per request; the agent returns null on no corpus or no key and the run continues | `src/lib/agents/impact.ts` |
| Traceability | `RequirementImpact.related` lists affected reqIds; `RequirementDoc.updatedBySource` records the last request. Nothing renders the chain | `impact.ts`, `requirements/store.ts` |
| Stakeholder loop | `StakeholderLink` plus `StakeholderFeedback` (COMMENT / APPROVED / CHANGES_REQUESTED) and a public `/share/[token]` | `prisma/schema.prisma`, `src/app/share/[token]/page.tsx` |
| Verification | CI check-runs, acceptance, bugfix, regression, per-branch preview, fail-closed when `requireBrowserVerification` is on, screenshots on `VerificationCheck` | `orchestrator.ts`, `src/lib/agents/tester.ts` |

Consequences to fix:

1. **No requirement identity.** BRD scenarios and acceptance criteria have no stable keys, so a Playwright check or a Jira ticket cannot point at the requirement it proves.
2. **No requirement history.** An accepted alteration destroys the text it replaced; nothing is diffable.
3. **No trace view.** The data to build request to requirement to ticket to branch to check to PR exists in six tables and is never shown as one chain.
4. **Impact is optional in practice.** No corpus or no key means no impact, and the approver is not told.
5. **No sign-off record.** Stakeholder comments are collected; required approvers are not.
6. **No change control.** A changed requirement after acceptance means a new request, which forks the trail.
7. **Gate hygiene.** The latest `Approval` is never re-read before a build, and `ACCEPTED` is never set, so the history does not record the acceptance decision.

## 3. Goals

- **G1** A requirement has an identity, a version history and a status that outlive the request.
- **G2** The chain requirement to scenario to ticket to handoff to code to Playwright check to PR to release is visible on one screen.
- **G3** Skipping impact analysis is an explicit, recorded decision by a named person.
- **G4** Stakeholder sign-off is per person and visible before the build.
- **G5** A requirement can change after acceptance without losing the original.
- **G6** Every build still passes the existing team gate and the existing verification; nothing in this spec weakens either.
- **G7** The acceptance decision is re-checked server-side before a build starts.

**Non-goals:** replacing Jira or GitHub, a second board, new AI providers, embeddings, real-time collaboration, a mobile app.

## 4. Invariants

1. **Delivery and testing stay.** Plan, Jira tickets, team gate, build branch, CI check-runs, acceptance, bug-fix review, regression, PR.
2. **Playwright is the verification of record.** Per-branch preview only, production never used for an unmerged branch, fail-closed when browser verification is required, screenshots persisted.
3. **`DONE` still requires passing verification.** New checks sit before `BUILDING`; none of them replaces a test.
4. **The team gate stays authoritative.** Do not duplicate its rules. Compose it.
5. **Tenancy.** Every new query filters by `companyId`. Every new action re-authenticates and checks a capability in `src/lib/auth.ts`.
6. **Queue.** New job kinds go in both the `JobKind` union and the dispatch loop. One worker per process.
7. **No AI, no break.** Every new agent step has a deterministic fallback; a missing key produces a labelled fallback, never a dead end.
8. **SQLite locally, Postgres in prod.** Schema changes ship with `prisma db push`.
9. **Tests are standalone `tsx` scripts** chained in `package.json`; CI runs `prisma generate`, `tsc --noEmit`, `npm test`, `next build`.

## 5. Workstreams

### P0. A. Gate hygiene (small, do first)

**Problem.** `runAfterApproval` checks the BRD row but not the decision on it. A stale or duplicated `after_approval` job, or a request moved back to an earlier stage, can therefore run team planning for a request that is no longer accepted. `ACCEPTED` and `BUILD_READY` are dead labels.

**Change.**

1. At the top of `runAfterApproval`, load the latest `Approval` for the request. If the latest decision is not `ACCEPTED` or `ALTERED`, log a warn, leave the request where it is, and return without planning.
2. `decideBrd` sets `status = "ACCEPTED"` before enqueuing (it currently leaves the request on `AWAITING_APPROVAL` until the worker moves it).
3. Add `src/lib/pipeline/build-gate.ts` with:

```ts
export type BuildGateResult = { ok: boolean; blockers: { code: string; message: string; href?: string }[] };

/** Composes the existing team gate with the new BA checks. */
export async function evaluateBuildGate(requestId: string): Promise<BuildGateResult>;
```

It calls `teamGateStatus` first, then adds: latest approval accepted, impact recorded or waived, required sign-offs met, diagrams present when the brief has them. Return the composed blockers.

4. `startDeliveryBuild` and `runAfterApproval` both call `evaluateBuildGate` instead of `teamGateStatus` alone. Same answers from one place.
5. Keep the two phases distinct. `decideBrd` still enqueues `after_approval` to run team planning; that job must not be blocked by team checks, because the team does not exist yet. The full `evaluateBuildGate` applies only on the build path: `startDeliveryBuild` before enqueueing, and `runAfterApproval` once delivery tasks exist. On a pass, log a `build_ready` event before enqueueing so the activity trail shows the gate pass.

**Acceptance.** A request without an accepted BRD cannot reach `BUILDING` even if every handoff is validated. A request that passes logs the acceptance and the gate pass before `BUILDING`.

### P0. B. Requirement identity and versions

**Problem.** One BRD row, no stable keys, alterations overwrite.

**Change.**

1. New model `BrdVersion` (section 7). Write one row on the initial draft and one on every accepted alteration, in the same transaction as the `Brd` upsert. Keep `Brd` as the current pointer so nothing else changes.
2. Give every acceptance criterion a local key (`AC-1`, `AC-2`) at draft time and store them as JSON on the version row. The key is stable across versions; a removed criterion keeps its key in history but is marked retired.
3. BRD scenarios get a local key (`SC-1`) in the same way. Gherkin stays human-readable; keys live in the version JSON, not in the prose, so the `.feature` files committed to the branch stay clean.
4. When impact drafts new or updated requirements, record the mapping in `RequirementTouch` (request, reqId, op, version).
5. The request page shows a version list with author, note, model, and a read-only two-column diff of narrative and Gherkin between any two versions.

**Acceptance.** Altering a BRD at the gate keeps version 1 readable. A check or ticket can name `AC-2` and the page links to it.

### P0. C. Traceability

**Problem.** The chain exists in data, not on screen.

**Change.**

1. New read model `src/lib/trace.ts`:

```ts
export async function getRequirementTrace(companyId: string, reqId: string): Promise<RequirementTrace>;
export async function getTraceRows(companyId: string, opts: { since: Date; limit?: number }): Promise<TraceRow[]>;
```

Compose from `RequirementTouch`, `RequirementDoc`, `DeliveryTicket`, `DeliveryTask`, `Build`, `VerificationCheck`, `PullRequestRef` and `Release`. Pure mapping functions separated from the queries so they are unit-testable.

2. New route `/requirements/[reqId]`: the requirement body, its versions, and the requests, tickets, handoffs, builds, checks and PRs that touched it. Add a link from `/requirements`.
3. New route `/trace` (BA and above): the portfolio matrix. Rows are requirements touched in the window; columns are request, ticket, handoff, build, check, PR, release.
4. On `/requests/[id]`, replace the flat **Impact on requirements** block with a chain table that includes the new and updated requirements, their tickets, and their checks. Keep the impact text.

**Acceptance.** From a requirement you can reach the PR that shipped it in two clicks, and from a request you can reach every requirement it touched.

### P1. D. Impact becomes a hard gate with a recorded waiver

**Problem.** `impact.ts` returns null on no corpus or no key and the run continues silently.

**Change.**

1. Persist the outcome on `RequirementImpact.status` (`RAN`, `NO_CORPUS`, `NO_PROVIDER`, `FAILED`), or as a `PipelineEvent` when there is no row.
2. `evaluateBuildGate` blocks with `IMPACT_NOT_RUN` unless a result exists or an `ImpactAcknowledgement` row exists.
3. On the approval screen show either the impact summary or "Impact could not run because X" with **Run without impact**. That action requires OWNER, ADMIN or BA, a typed reason, and writes the acknowledgement with user and timestamp.
4. Show the waiver on the request page and in the internal section of the release note.

**Acceptance.** A request with no impact result cannot build until someone records why that is acceptable.

### P1. E. Stakeholder sign-off

**Problem.** Feedback is optional and unowned.

**Change.**

1. New model `RequestSignoff`. Creating a stakeholder link can create a matching sign-off row; the BA can add expected signers without a link.
2. A response on `/share/[token]` of `APPROVED` or `CHANGES_REQUESTED` closes the matching row.
3. The request page shows a sign-off table: name, role, required, state, when.
4. `Company.requiredSignoffs Int @default(0)`. Above zero, the gate requires that many approvals and no open `CHANGES_REQUESTED`.
5. `CHANGES_REQUESTED` appears on the approval card, not only in the activity log.

**Acceptance.** With a minimum set, a build cannot start while a required signer is pending or has requested changes.

### P2. F. Change control after acceptance

**Problem.** A changed requirement forks a new request.

**Change.**

1. New model `ChangeRequest` with `status`: `draft | accepted | rejected | merged`.
2. **Request change** on an accepted, parked or built request opens a form: what changed, why, which requirement ids. Accepting writes a new `BrdVersion`, sets the request back to `ACCEPTED`, clears `teamValidatedAt`, marks affected `DeliveryTask` rows `changes`, and re-runs the gate. The previous build and PR stay attached as history.
3. If a PR exists, append to the same branch by default, with a company setting to force a new branch. The PR body links the change request.
4. Rejected changes keep the reason.

**Acceptance.** A post-acceptance change produces a new version and a re-opened gate, and the earlier PR is still visible against the same request.

## 6. What changes inside delivery, and what does not

Unchanged: `runPlanner`, `runTicketCreation`, `runDeliveryTeam`, `teamGateStatus`, `runBuilder`, `waitForBranchChecks`, `runAcceptance`, `runBugFix`, `runRegression`, `runPr`, preview resolution, screenshot storage, the fail-closed rule, and `DONE` only after a PR.

Changed in two small places:

1. `runAfterApproval` evaluates `evaluateBuildGate` instead of `teamGateStatus` alone, and re-checks the latest approval.
2. `VerificationCheck` gains `reqIds` and `scenario`. The tester writes the keys it exercised, which is what makes the test column of the trace matrix real. This is additive: a check that names no keys still passes.

Nothing else in the delivery or testing path changes.

## 7. Data model changes

```prisma
model BrdVersion {
  id                 String   @id @default(cuid())
  requestId          String
  request            Request  @relation(fields: [requestId], references: [id], onDelete: Cascade)
  version            Int
  narrative          String
  gherkin            String
  acceptanceCriteria String   @default("[]") // JSON [{ key, text, retired? }]
  scenarios          String   @default("[]") // JSON [{ key, name }]
  devOpsNotes        String   @default("[]")
  model              String
  authorId           String?
  note               String?
  createdAt          DateTime @default(now())

  @@unique([requestId, version])
  @@index([requestId])
}

model RequirementTouch {
  id           String   @id @default(cuid())
  companyId    String
  company      Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)
  requestId    String
  request      Request  @relation(fields: [requestId], references: [id], onDelete: Cascade)
  reqId        String
  op           String // new | updated | affected
  afterVersion Int?
  createdAt    DateTime @default(now())

  @@unique([requestId, reqId, op])
  @@index([companyId, reqId])
}

model ImpactAcknowledgement {
  id        String   @id @default(cuid())
  requestId String   @unique
  request   Request  @relation(fields: [requestId], references: [id], onDelete: Cascade)
  userId    String
  reason    String
  createdAt DateTime @default(now())
}

model RequestSignoff {
  id         String    @id @default(cuid())
  requestId  String
  request    Request   @relation(fields: [requestId], references: [id], onDelete: Cascade)
  name       String
  email      String?
  role       String    @default("stakeholder")
  required   Boolean   @default(true)
  decision   String    @default("PENDING") // PENDING | APPROVED | CHANGES_REQUESTED
  feedbackId String?
  decidedAt  DateTime?
  createdAt  DateTime  @default(now())

  @@index([requestId])
}

model ChangeRequest {
  id          String    @id @default(cuid())
  companyId   String
  company     Company   @relation(fields: [companyId], references: [id], onDelete: Cascade)
  requestId   String
  request     Request   @relation(fields: [requestId], references: [id], onDelete: Cascade)
  title       String
  reason      String
  reqIds      String    @default("[]")
  status      String    @default("draft") // draft | accepted | rejected | merged
  brdFrom     Int?
  brdTo       Int?
  createdById String
  decidedById String?
  decidedAt   DateTime?
  createdAt   DateTime  @default(now())

  @@index([requestId])
  @@index([companyId, status])
}
```

Column additions:

- `Company.requiredSignoffs Int @default(0)`
- `VerificationCheck.reqIds String @default("[]")`
- `VerificationCheck.scenario String?`
- `RequirementImpact.status String @default("RAN")` (RAN | NO_CORPUS | NO_PROVIDER | FAILED)

Prisma requires both sides of every relation, so add the back-relation arrays in the same change: `Company.requirementTouches`, `Company.changeRequests`; `Request.brdVersions`, `Request.requirementTouches`, `Request.impactAcknowledgement`, `Request.signoffs`, `Request.changeRequests`. `prisma validate` fails without them.

Backfill on first run after deploy:

1. For every request with a `Brd` and no `BrdVersion`, insert one version from the current `Brd` (author null, note "backfilled").
2. Do not invent sign-offs. Zero required means no sign-off gate.
3. Leave existing statuses alone; the new gate produces blockers instead of rewriting history.

## 8. Server actions and routes

| Action | File | Guard | Effect |
|---|---|---|---|
| `acknowledgeImpact(formData)` | `src/app/actions/requests.ts` | OWNER/ADMIN/BA | writes `ImpactAcknowledgement`, logs event |
| `addSignoff(formData)` | `src/app/actions/stakeholder.ts` | `can.manageMembers` or BA | creates `RequestSignoff` |
| `removeSignoff(formData)` | same | same | deletes a pending row only |
| `openChangeRequest(formData)` | `src/app/actions/changes.ts` (new) | BA and above | creates a draft change |
| `decideChangeRequest(formData)` | same | OWNER/ADMIN/BA | accepts or rejects, applies the version |

Routes:

- `/requests/[id]` order becomes: Product owner, View the UI, Jira, Stakeholder link and sign-offs, Methodology, Original request, Confirmed brief, UX check, **Requirements** (BRD plus versions and diff), **Impact and trace**, Decisions, Plan, Diagrams, **Delivery team**, Delivery tickets, Build, Verification, Pull request, Activity.
- `/requirements/[reqId]` (new): one requirement and everything that touched it.
- `/trace` (new): the portfolio matrix, BA and above.

## 9. UI rules

- Requirements lead the page. Build and verification stay, below the gate.
- Every blocker links to the control that clears it.
- The UI reads `evaluateBuildGate`; it never re-implements readiness.
- Keep model provenance visible: BRD model, fallback flags, impact status.
- Keep the current visual language. No new component library, no new colour tokens.

## 10. Acceptance criteria

```gherkin
Feature: Requirement history
  Scenario: Altering a BRD keeps the previous text
    Given a BRD at version 1
    When the BA alters the narrative at the approval gate
    Then version 2 is stored with the author and note
    And version 1 is still readable and diffable

  Scenario: Criteria keep their keys
    Given a BRD with acceptance criteria AC-1 and AC-2
    When the BA removes AC-2 and saves
    Then AC-2 is marked retired, not reused
    And a later criterion is never issued the key AC-2
```

```gherkin
Feature: Traceability
  Scenario: A shipped test points at its criterion
    Given an acceptance criterion AC-2 on a request
    When the Playwright acceptance check passes
    Then the check records AC-2 and the requirement ids it covered
    And /trace shows the link from requirement to check to PR

  Scenario: Two requests touch one requirement
    Given a requirement updated by request A and later by request B
    When the BA opens the requirement
    Then both requests and both PRs are listed in order
```

```gherkin
Feature: Impact
  Scenario: Missing impact blocks the build
    Given a request whose impact analysis returned no result
    When the BA tries to start the build
    Then the build is blocked with "impact has not run"

  Scenario: A named waiver unblocks it
    Given the same request
    When an OWNER, ADMIN or BA records a reason to run without impact
    Then the waiver is stored with the user and timestamp
    And the build gate no longer blocks on impact
```

```gherkin
Feature: Stakeholder sign-off
  Scenario: Changes requested block the build
    Given a stakeholder response of CHANGES_REQUESTED
    When the BA tries to start the build
    Then the build is blocked and the response is shown on the approval card

  Scenario: Required sign-offs are counted
    Given a company that requires two sign-offs
    When one of two required stakeholders has approved
    Then the build is blocked with one sign-off missing
```

```gherkin
Feature: Gate hygiene
  Scenario: A queued job cannot build an unapproved request
    Given a request whose BRD was never accepted
    When an after_approval job is processed
    Then no planning or build begins
    And a warning event records the missing approval

  Scenario: Status history shows acceptance
    Given an accepted BRD
    When the request moves on
    Then the activity log records the acceptance and the build-ready gate pass
```

```gherkin
Feature: Verification is unchanged
  Scenario: A passing build still needs browser verification
    Given a gate-cleared request
    When the build passes CI but the acceptance check fails
    Then no PR is opened
    And the request is FAILED with the check output stored

  Scenario: No preview, browser verification required
    Given a company with browser verification required
    And no per-branch preview URL
    Then the run fails before the PR and says why
```

## 11. Test plan

New pure-logic scripts, added to the `npm test` chain:

| Script | Covers |
|---|---|
| `scripts/test-build-gate.ts` | Composition of the team gate with approval, impact, sign-off and diagram checks; the existing team cases stay covered |
| `scripts/test-trace.ts` | `getRequirementTrace` and `getTraceRows` fixtures, including a requirement touched by two requests |
| `scripts/test-impact-gate.ts` | NO_CORPUS / NO_PROVIDER / FAILED outcomes and the waiver |
| `scripts/test-brd-versions.ts` | Version write on accept and alter, key issuance and retirement, backfill |

Existing suites must stay green, including `test-acceptance-review`, `test-preview`, `test-requirements-seed`, `test-impact`, `test-tickets`, `test-diagrams`. Run `npx tsc --noEmit` and `npm run build`.

Manual QA: the demo workspace with no AI key (fallback text and the waiver path), then with a DeepSeek key (real BRD, impact, versions), then one full run through the PR on a scratch repo.

## 12. Rollout

1. **P0 A** gate hygiene, small and independent.
2. **P0 B and C** requirement versions and trace. Ship together; trace depends on identity.
3. **P1 D and E** impact gate and sign-off. Opt-in through `Company.requiredSignoffs` and `requireImpactAcknowledgement`.
4. **P2 F** change control.

Each phase is independently shippable. Do not announce the product as a requirements system before phases 1 and 2 land.

## 13. Risks

| Risk | Mitigation |
|---|---|
| Legacy rows cannot pass the new gate | Backfill versions; show blockers; one-time BA acknowledgement for old requests, with a note |
| Double build from an old queued job | Approval re-check at the top of `runAfterApproval` plus the existing status guards |
| AI cost from re-drafting versions | Versions are written only on explicit actions: initial draft, accepted alteration, change request |
| UI and server disagree | Single `evaluateBuildGate`; the UI reads it |
| Sign-off fatigue | Default zero required; opt-in per company |
| Trace matrix slows down | Read model capped to 90 days and 200 rows, indexed on `companyId` and `reqId` |

## 14. Definition of done

- Every requirement has a stable id, a version history and a visible status.
- Every acceptance criterion has a key that a Playwright check can name.
- The chain requirement to check to PR is visible on one screen.
- Impact cannot be skipped without a named waiver.
- Required stakeholders are recorded and counted.
- An accepted requirement can change without losing its history.
- A build cannot start without an accepted BRD, a validated NOW decision, every handoff validated, and the new gates satisfied.
- Build, Playwright verification, the fail-closed preview rule and the `DONE` condition are behaviourally unchanged.
