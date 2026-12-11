# MyLittleBA Learning & Competency Platform — Deep Plan

> **
Future direction.
** 
Not built. Courses and certification are not part of the current product.


**Status:** strategy and architecture plan  
**Date:** 2026-12-01  
**Owner:** product / BA / learning  
**Related:** [Curriculum catalog](./learning/CURRICULUM.md) · [Certification map](./learning/CERTIFICATIONS.md) · [Phase 2 roadmap](./PHASE-2-ROADMAP.md)

## 1. Executive summary

MyLittleBA already turns a stakeholder request into requirements, tickets, code and a
pull request. The next differentiator is not another agent — it is making the
**BA who uses MyLittleBA better while they do the work**.

The learning platform should be:

- **in-flow**, not a separate LMS people forget to open;
- **evidence-based**, not completion-based;
- **link-first**, using curated external resources without copying them;
- **process-aware**, recommending the right technique at the exact MyLittleBA stage;
- **AI-assisted**, with citations, rubrics and a coach that teaches rather than
  guesses;
- **commercially useful**, as retention, upsell, certification and enterprise
  training revenue.

The product thesis:

> Every requirement MyLittleBA drafts is also a chance to teach the BA the technique
> that would have made it better.

## 2. Why this belongs in MyLittleBA

Requirements quality is limited by BA skill, not by document tooling. The same
request can produce a shallow ticket or a complete, testable, traceable BRD
depending on whether the BA knows:

- how to elicit the missing decision;
- which modelling technique fits;
- how to write testable acceptance criteria;
- how to separate business rules from implementation;
- how to identify non-functional requirements;
- how to hand off to design, engineering and QA.

A normal LMS teaches these in the abstract. MyLittleBA can teach them **against the
live request**, then prove the BA applied them. That is the wedge.

### Business value

- **Retention:** learning makes MyLittleBA part of career growth, not just tooling.
- **Differentiation:** competitors can copy agents; a living competency system
  with evidence is harder to copy.
- **Expansion:** team analytics, manager dashboards, certification cohorts.
- **New revenue:** Academy add-on, certification, partner content, services.
- **Better outcomes:** better requirements mean fewer clarification loops and
  less rework, which is the core promise of the product.

## 3. Personas and jobs to be done

| Persona | Job to be done | What they need |
| --- | --- | --- |
| Individual BA | “Help me grow while I deliver.” | skill profile, micro-lessons, templates, evidence portfolio |
| Senior / lead BA | “Make the team consistent.” | team skill map, playbooks, review rubrics, coaching |
| Stakeholder | “I need to be heard and understand what I approved.” | plain-language learning, examples, approval context |
| Product manager | “Improve discovery quality.” | discovery techniques, prioritisation, customer evidence |
| Delivery lead | “Reduce rework and handoff gaps.” | definition of ready, traceability, QA coverage |
| L&D / enablement | “Prove training changed behaviour.” | assessments, evidence, reporting, certification |
| Agency / consultancy | “Sell and deliver better BA work.” | client-ready artefacts, methodology, certification |
| Admin / security | “Control access and data.” | SSO, roles, audit, content governance |

## 4. Product principles

1. **Learn in the flow of work.** The primary surface is the request, BRD,
   requirement, Jira ticket or QA check — not a separate course catalogue.
2. **Smallest useful intervention.** A 3–8 minute lesson, checklist or template
   beats a 4-hour course when the user is blocked.
3. **Evidence over completion.** “Watched the video” is not competence. A
   completed artefact, rubric review or applied change is.
4. **Cite everything.** Every recommendation links to a source. The AI coach
   never invents a resource.
5. **Link-first, license before embedding.** Prefer authoritative external
   resources; only host content MyLittleBA owns or licenses.
6. **Role-aware, not role-limited.** A developer can learn requirements; a BA
   can learn enough Figma to collaborate.
7. **Accessible and localisable.** WCAG-aligned, transcript-first, captions,
   plain language, RTL-ready.
8. **Spaced and retrievable.** Revisit weak skills at the moment they matter,
   not only in a course player.
9. **Human escalation.** Complex judgement goes to a mentor/reviewer, not an
   overconfident model.
10. **Measurable.** Every feature has a learning, product and business metric.

## 5. Competency framework

### 5.1 Domains

| ID | Domain | What it covers |
| --- | --- | --- |
| `FND` | BA foundations | role, mindset, BABOK, ethics, business context |
| `DISC` | Discovery & elicitation | interviews, workshops, observation, research |
| `STK` | Stakeholders & facilitation | mapping, alignment, conflict, communication |
| `REQ` | Requirements | stories, use cases, Gherkin, AC, NFR, rules |
| `MOD` | Modelling & analysis | UML, BPMN, ERD, C4, SIPOC, root cause |
| `UX` | UX & product design | research, journeys, IA, usability, accessibility |
| `FIG` | Figma & prototyping | components, variants, prototypes, handoff |
| `DATA` | Data & API literacy | SQL, entities, integrations, OpenAPI, privacy |
| `AGILE` | Agile delivery | Scrum, Kanban, story mapping, estimation |
| `PMBOK` | Predictive / PMO | charter, scope, WBS, risk, cost, quality |
| `QA` | Quality & acceptance | test strategy, UAT, regression, coverage |
| `AI` | AI-assisted BA | prompting, verification, ethics, playbooks |
| `DOM` | Domain & industry | SaaS, fintech, health, public sector |
| `CON` | Consulting & communication | client work, proposals, executive comms |

### 5.2 Levels

| Level | Meaning | Evidence |
| --- | --- | --- |
| `1 — Awareness` | recognises the technique and when it applies | quiz, reflection |
| `2 — Practitioner` | applies it with templates and review | real artefact + rubric |
| `3 — Advanced` | adapts it to ambiguous situations | complex artefact, peer review |
| `4 — Lead` | teaches it, sets standards, reviews others | mentoring, playbook, certification |

### 5.3 Evidence types

- artefact produced in MyLittleBA (BRD, requirement, model, test plan);
- rubric-scored practical task;
- assessment attempt;
- peer or manager review;
- delivery outcome (approved requirement, merged PR, passed QA);
- reflection linked to a real request;
- external certificate or course completion (imported, not trusted alone).

## 6. Learning architecture

### 6.1 Content hierarchy

```
Program
  └── Course
        └── Module
              └── Lesson
                    ├── Resource(s)
                    ├── Practice
                    └── Reflection
        └── Assessment
              └── Rubric
                    └── Evidence
```

### 6.2 Content types

| Type | Use | Example |
| --- | --- | --- |
| `explainer` | short concept | “What makes acceptance criteria testable?” |
| `video` | external or owned lesson | Figma components tutorial |
| `reading` | article/book chapter link | BABOK technique reference |
| `template` | reusable artefact | NFR checklist, story map, risk register |
| `checklist` | in-flow guardrail | Definition of Ready |
| `exercise` | practice on a real or synthetic case | rewrite this AC |
| `case-study` | worked example | fintech onboarding BRD |
| `tool-tutorial` | software skill | Figma auto layout, Jira backlog |
| `glossary` | shared language | “epic”, “use case”, “business rule” |
| `reflection` | metacognition | what did you assume? |
| `assessment` | proof of competence | artefact review |
| `playbook` | company-specific method | MyLittleBA’s discovery playbook |

### 6.3 Course metadata

Every course must declare:

- owner, author, reviewer, version, review date;
- domains and skills;
- level and prerequisites;
- duration and lesson count;
- outcomes;
- resources with licence and attribution;
- practical task and rubric;
- assessment type and pass score;
- accessibility and transcript status;
- localisation status;
- source type: owned, licensed, link-only.

### 6.4 Learning path rules

A path is a sequence of courses plus practice, not a playlist. It must have:

- entry criteria;
- exit evidence;
- a capstone artefact;
- spaced review;
- a mentor/reviewer option;
- a mapping to at least one MyLittleBA process stage.

## 7. Structured curriculum

**Implementation note:** the first build is the
[methodology engine](./METHODOLOGY-ENGINE.md), not the Academy. The selected
BABOK/IREB/PMBOK/Scrum/BDD/SAFe/PRINCE2 packs drive the process; courses later
explain the techniques behind those process steps. The full catalogue is in
[learning/CURRICULUM.md](./learning/CURRICULUM.md). The programme map is:

| Programme | Primary domains | Audience | Outcome |
| --- | --- | --- | --- |
| BA Foundations | FND, STK | new BAs, career changers | confident practitioner baseline |
| Discovery Excellence | DISC, STK, UX | BAs, PMs | complete, unbiased discovery |
| Requirements Engineering | REQ, MOD, QA | BAs, product | testable, traceable requirements |
| UX for BAs | UX, FIG | BAs, product | usable flows and design handoff |
| Figma for Delivery | FIG, UX | BAs, designers, devs | prototype and inspect with confidence |
| Visual Modelling | MOD, DATA | BAs, architects | UML/BPMN/ERD/C4 literacy |
| Data & API Literacy | DATA | BAs, product | credible data/API requirements |
| Agile Delivery | AGILE, QA | whole team | backlog, estimation, flow |
| PMBOK & Predictive | PMBOK, STK | PMs, regulated teams | plan-driven delivery literacy |
| Quality & Acceptance | QA, REQ | BAs, QA | acceptance that proves behaviour |
| AI-Assisted BA | AI, REQ | all | safe, cited AI use |
| Domain Academies | DOM | vertical teams | industry-specific judgement |
| Consulting BA | CON, STK | agencies, freelancers | sell and deliver BA work |

## 8. Infusing learning into the BA process

### 8.1 Stage map

| MyLittleBA stage | Capability | Trigger in the product | Learning intervention | Artefact / guardrail |
| --- | --- | --- | --- | --- |
| Request intake | problem framing | title describes a solution, not a problem | 4-min “problem vs solution” lesson | problem statement template |
| Discovery | interviewing, stakeholder mapping | brief lacks users, outcomes or conflicts | question bank, stakeholder map, interview practice | discovery checklist |
| Discovery close | assumptions, decisions | open items remain or answers conflict | decision log lesson | confirmed brief + assumptions |
| UX check | research, journeys | UI change with no flow or prototype | journey-map micro-lesson, Figma starter | flow + prototype link |
| Analysis | current/future state | no current-state evidence | SIPOC, 5 whys, process map | current/future-state model |
| BRD | Gherkin, AC, NFR | missing edge cases, NFRs or testability | AC rubric, NFR checklist, example mapping | quality score before approval |
| Impact | traceability, dependencies | related requirements not reviewed | impact-analysis lesson | approved impact set |
| Plan | story mapping, estimation | large or vague scope | story map, slicing, WSJF | sliced plan |
| Jira | definition of ready | ticket lacks AC or dependencies | DoR checklist | dev-ready ticket |
| Build | technical literacy | BA cannot judge trade-offs | API/data literacy micro-lesson | informed decision note |
| QA | acceptance, regression | criteria not mapped to tests | Gherkin-to-test lesson | test coverage map |
| Release | change communication | release created without notes | release-note template | release pack |
| Cross-cutting | AI literacy | low-confidence or uncited output | verification lesson | human review note |

### 8.2 Recommendation engine

The engine should combine:

- **role and skill profile** — what the person knows;
- **current artefact** — what is missing or weak;
- **process stage** — what decision is next;
- **history** — repeated mistakes, stale skills, prior lessons;
- **context** — domain, regulated vs exploratory, team playbook;
- **timing** — don’t interrupt a live approval; teach before or after.

Output is a card:

> **Missing NFRs**  
> This BRD has no performance, security or accessibility criteria.  
> [6-min lesson] [Use NFR checklist] [Ask the AI coach] [Ignore for now]

Rules:

- never block the pipeline for a lesson;
- allow “I know this” and suppress repeats;
- show why the recommendation appeared;
- link to the exact stage artefact;
- record whether the user applied it;
- prefer one recommendation at a time.

### 8.3 Learning moments by surface

| Surface | Moment | Example |
| --- | --- | --- |
| Request detail | discovery is stuck | “Ask better follow-ups” |
| BRD review | weak acceptance criteria | inline rubric + rewrite exercise |
| Impact panel | unfamiliar dependency | traceability explainer |
| Project page | no baseline | “What a product baseline is” |
| Requirements page | repeated missing NFRs | domain NFR pack |
| Release page | poor release notes | audience-specific writing lesson |
| Settings | first integration | 3-step setup walkthrough |
| Dashboard | low adoption | manager playbook |

## 9. AI learning coach

### Modes

- **Explain** — define a concept in the user’s context.
- **Coach** — ask Socratic questions instead of giving the answer.
- **Critique** — score an artefact against a rubric.
- **Simulate** — role-play a stakeholder or challenging workshop.
- **Quiz** — retrieval practice with explanations.
- **Plan** — turn a skill gap into a short learning plan.
- **Cite** — return sources from the approved resource library.
- **Reflect** — prompt after a real request: what would you do differently?

### Guardrails

- retrieval only from approved resources and company knowledge;
- every factual claim has a citation or is labelled as a suggestion;
- no fake course links;
- no certification without human/rubric assessment;
- escalate high-stakes judgement to a mentor;
- log prompts and recommendations for audit;
- separate “learning” from “production truth”;
- respect tenant privacy; do not train on customer data without consent.

## 10. Assessment and certification

The external credential map — IIBA, PMI, BCS, IREB, IQBBA, Scrum.org, Scrum
Alliance, SAFe, ICAgile, ABPMP, ISTQB, NN/g, IAPP and others — is maintained in
[learning/CERTIFICATIONS.md](./learning/CERTIFICATIONS.md). MyLittleBA both prepares
for and recognises those credentials, but does not claim equivalence.

### Assessment mix

- 20% knowledge checks (concepts, terminology);
- 50% artefact-based tasks (BRD, model, test plan, Figma handoff);
- 20% scenario judgement (ambiguous stakeholder, conflicting requirements);
- 10% reflection and peer/manager review.

### Rubric example — acceptance criteria

| Criterion | 0 | 1 | 2 | 3 |
| --- | --- | --- | --- | --- |
| Testable | opinion | partly observable | observable outcome | observable + measurable |
| Edge cases | none | one | several | complete failure/permission/empty states |
| Business language | jargon | mixed | mostly plain | stakeholder-ready |
| Traceability | none | loose | linked to requirement | linked to test + source |

### Certification

Working name: **MyLittleBA Certified BA** at Foundation, Practitioner and Lead
levels.

- evidence-based, not video-completion-based;
- verifiable certificate ID;
- recertification every 24 months;
- aligned to, but not claiming equivalence with, IIBA/PMI/Agile credentials;
- employer/manager sign-off for Lead;
- published assessment policy and appeals process.

## 11. Data model

Suggested Prisma-shaped models (all tenant-scoped where relevant):

```prisma
model Skill {
  id          String   @id @default(cuid())
  key         String   @unique   // e.g. "REQ.acceptance-criteria"
  domain      String              // FND | DISC | REQ | ...
  name        String
  description String   @default("")
  levels      String   @default("[]") // JSON descriptors
  createdAt   DateTime @default(now())
}

model Program {
  id          String   @id @default(cuid())
  slug        String   @unique
  title       String
  summary     String   @default("")
  audience    String   @default("")
  outcomes    String   @default("[]")
  status      String   @default("draft")
  courses     Course[]
}

model Course {
  id              String   @id @default(cuid())
  programId       String?
  slug            String   @unique
  title           String
  summary         String   @default("")
  level           String   @default("practitioner")
  domains         String   @default("[]")
  durationMinutes Int      @default(0)
  prerequisites   String   @default("[]")
  outcomes        String   @default("[]")
  version         String   @default("1.0.0")
  status          String   @default("draft") // draft | review | published | retired
  sourceType      String   @default("owned") // owned | licensed | link-only
  license         String   @default("")
  modules         Module[]
  assessment      Assessment?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}

model Module {
  id        String   @id @default(cuid())
  courseId  String
  course    Course   @relation(fields: [courseId], references: [id], onDelete: Cascade)
  order     Int
  title     String
  summary   String   @default("")
  lessons   Lesson[]
}

model Lesson {
  id              String   @id @default(cuid())
  moduleId        String
  module          Module   @relation(fields: [moduleId], references: [id], onDelete: Cascade)
  order           Int
  title           String
  type            String   // explainer | video | reading | exercise | reflection | quiz
  durationMinutes Int      @default(5)
  body            String   @default("")
  transcript      String   @default("")
  skills          String   @default("[]")
  resources       String   @default("[]") // JSON resource IDs/URLs
  rubricId        String?
  status          String   @default("draft")
}

model Resource {
  id            String   @id @default(cuid())
  title         String
  provider      String
  url           String
  type          String   // article | video | book | course | docs | template
  level         String   @default("all")
  domains       String   @default("[]")
  durationMinutes Int?
  license       String   @default("link-only")
  attribution   String   @default("")
  lastCheckedAt DateTime?
  broken        Boolean  @default(false)
  createdAt     DateTime @default(now())
}

model Enrollment {
  id         String   @id @default(cuid())
  userId     String
  courseId   String?
  pathId     String?
  status     String   @default("active")
  startedAt  DateTime @default(now())
  completedAt DateTime?
}

model Progress {
  id         String   @id @default(cuid())
  userId     String
  lessonId   String
  state      String   @default("not_started") // not_started | in_progress | complete
  percent    Int      @default(0)
  minutes    Int      @default(0)
  lastSeenAt DateTime @default(now())
  @@unique([userId, lessonId])
}

model Assessment {
  id          String   @id @default(cuid())
  courseId    String?
  title       String
  type        String   // quiz | artefact | scenario | peer
  rubricId    String?
  passScore   Int      @default(80)
  instructions String  @default("")
}

model Rubric {
  id          String   @id @default(cuid())
  key         String   @unique
  title       String
  criteria    String   // JSON
  version     String   @default("1.0.0")
}

model Attempt {
  id           String   @id @default(cuid())
  userId       String
  assessmentId String
  score        Int?
  evidence     String   @default("{}")
  feedback     String   @default("")
  reviewerId   String?
  createdAt    DateTime @default(now())
}

model Evidence {
  id          String   @id @default(cuid())
  userId      String
  requestId   String?
  skillKey    String
  type        String   // artefact | outcome | review | reflection
  artifactUrl String   @default("")
  rubricResult String  @default("{}")
  verifiedBy  String?
  createdAt   DateTime @default(now())
}

model Certificate {
  id             String   @id @default(cuid())
  userId         String
  programId      String
  level          String
  verificationCode String @unique
  issuedAt       DateTime @default(now())
  expiresAt      DateTime?
}

model Recommendation {
  id         String   @id @default(cuid())
  userId     String
  requestId  String?
  stage      String
  skillKey   String
  resourceId String?
  reason     String
  state      String   @default("shown") // shown | applied | dismissed
  createdAt  DateTime @default(now())
}

model LearningMoment {
  id          String   @id @default(cuid())
  stage       String
  triggerKey  String   @unique
  title       String
  body        String
  skillKeys   String   @default("[]")
  resourceIds String   @default("[]")
  templateIds String   @default("[]")
  status      String   @default("active")
}

model Template {
  id        String   @id @default(cuid())
  key       String   @unique
  title     String
  type      String
  body      String
  skills    String   @default("[]")
  stage     String   @default("")
  version   String   @default("1.0.0")
}

model GlossaryTerm {
  id          String   @id @default(cuid())
  companyId   String?
  term        String
  definition  String
  aliases     String   @default("[]")
  source      String   @default("")
  @@index([companyId])
}
```

### Key rules

- content is versioned and can be retired without breaking historical evidence;
- recommendations and evidence are tenant-scoped;
- external resources are stored as links with attribution and last-checked date;
- assessments are immutable once attempted (new version instead of editing);
- certificates point to a snapshot of the rubric and evidence.

## 12. UX surfaces

### 12.1 Academy
- programmes, paths, courses, search, level filters;
- “continue learning” and “recommended for your current work”;
- progress and evidence, not just percentages.

### 12.2 Learn while working
- inline cards inside request, BRD, impact, plan, Jira, QA and release;
- one recommendation at a time;
- “apply to this artefact” action;
- “why am I seeing this?” explanation;
- dismiss/snooze.

### 12.3 Skill profile
- competency map by domain;
- evidence-backed levels;
- gaps against role/team profile;
- next best action;
- exportable portfolio.

### 12.4 Resource library
- curated links with provider, type, level, duration, licence;
- search and collections;
- broken-link reporting;
- “save to path” and “assign to team”.

### 12.5 Course player
- transcript-first video;
- reading with highlights and notes;
- exercises that use the current request or a sandbox case;
- rubric feedback;
- reflection;
- accessible keyboard navigation.

### 12.6 Practice lab
- synthetic stakeholder scenarios;
- “critique my BRD”;
- UML/BPMN/ERD builder with validation;
- Figma handoff checklist;
- Jira/Confluence export exercise.

### 12.7 Manager / L&D dashboard
- team skill heatmap;
- evidence coverage;
- certification status;
- assigned paths;
- correlation with delivery outcomes;
- export for performance reviews.

### 12.8 Content operations
- authoring, review, publish, retire;
- resource link checker;
- licence and attribution fields;
- localisation status;
- assessment calibration.

## 13. Content sourcing and licensing

### Tier 1 — MyLittleBA-owned
Short explainers, templates, checklists, rubrics, playbooks, case studies,
assessments. This is the core IP.

### Tier 2 — licensed / partnered
Courses and assessments from training providers, universities, certification
bodies or domain experts. Requires written licence, territory, term, price and
attribution.

### Tier 3 — link-only
Authoritative external resources. Link and attribute; do not copy or rehost
without permission.

### Candidate source library

| Topic | Source | Use |
| --- | --- | --- |
| BA body of knowledge | [IIBA](https://www.iiba.org/) | BABOK, ECBA/CCBA/CBAP paths |
| BA certifications | [BCS](https://www.bcs.org/qualifications-and-certifications/certifications-for-professionals/business-analysis/) | Foundation → Expert BA |
| Requirements engineering | [IREB](https://www.ireb.org/en/certification/) | CPRE Foundation/Advanced/Expert |
| BA certification | [IQBBA](https://www.iqbba.org/) | CFLBA/CALBA/CELBA |
| Project management | [PMI](https://www.pmi.org/) | PMBOK, PMI-PBA, PMI-ACP, PMP |
| Agile | [Agile Alliance](https://www.agilealliance.org/) | agile practice guides |
| Scrum | [Scrum.org](https://www.scrum.org/) / [Scrum Guide](https://scrumguides.org/) | Scrum foundations |
| Scrum certification | [Scrum Alliance](https://www.scrumalliance.org/get-certified) | CSM, CSPO, CAL |
| Agile certifications | [ICAgile](https://www.icagile.com/certifications) | ICP-BAF, ICP-APO, ICP-ACC |
| Kanban | [Kanban University](https://kanban.university/) | flow and Kanban |
| SAFe | [Scaled Agile](https://scaledagileframework.com/) | enterprise agile literacy |
| Process management | [ABPMP](https://www.abpmp.org/) | CBPP |
| Project/change methods | [APMG](https://apmg-international.com/) / [PeopleCert](https://www.peoplecert.org/) | AgileBA, AgilePM, PRINCE2, MSP |
| Business process | [OMG OCEB](https://www.omg.org/oceb/) | process management credential |
| Enterprise architecture | [TOGAF](https://www.opengroup.org/togaf) / [BIZBOK](https://businessarchitectureguild.org/) | architecture literacy |
| Testing | [ISTQB](https://www.istqb.org/certifications) | test foundations and agile testing |
| AI governance | [IAPP AIGP](https://iapp.org/certify/aigp/) | AI governance literacy |
| Analytics | [Microsoft Learn](https://learn.microsoft.com/en-us/credentials/certifications/data-analyst-associate/) / [Google](https://www.coursera.org/professional-certificates/google-data-analytics) | data analyst paths |
| Jira / Confluence | [Atlassian docs](https://support.atlassian.com/) | tool tutorials |
| UX research | [Nielsen Norman Group](https://www.nngroup.com/) | research, usability, IA |
| UX education | [Interaction Design Foundation](https://www.interaction-design.org/) | UX foundations |
| Figma | [Figma Learn](https://help.figma.com/hc/en-us/categories/360002051613-Figma-learn) | components, prototyping, handoff |
| UML | [OMG UML](https://www.omg.org/spec/UML/) | notation reference |
| BPMN | [OMG BPMN](https://www.omg.org/spec/BPMN/) | process modelling |
| Diagrams as code | [Mermaid](https://mermaid.js.org/) / [PlantUML](https://plantuml.com/) | versioned models |
| BDD / Gherkin | [Cucumber docs](https://cucumber.io/docs/gherkin/) | scenarios and example mapping |
| API design | [OpenAPI](https://www.openapis.org/) | API contracts |
| Accessibility | [W3C WCAG](https://www.w3.org/WAI/WCAG22/quickref/) | inclusive design |
| Product discovery | [Product Talk](https://www.producttalk.org/) | continuous discovery |
| Story mapping | [Jeff Patton](https://www.jpattonassociates.com/user-story-mapping/) | story mapping |
| Shape Up | [Basecamp](https://basecamp.com/shapeup) | scoping and appetite |
| Use cases | [Alistair Cockburn](https://alistair.cockburn.us/) | use-case writing |
| Requirements | [Karl Wiegers](https://www.karlwiegers.com/) | requirements engineering |
| Specification by example | [Gojko Adzic](https://gojko.net/) | collaborative specification |
| UX certificate | [Google UX Design](https://www.coursera.org/professional-certificates/google-ux-design) | structured UX path |
| General courses | [Coursera](https://www.coursera.org/) / [edX](https://www.edx.org/) / [LinkedIn Learning](https://www.linkedin.com/learning/) | licensed/affiliate options |

### Content governance

- every resource has an owner and last-checked date;
- broken-link monitor runs weekly;
- external content is reviewed for quality, bias and accessibility;
- no copied paywalled material;
- licence metadata is mandatory before publish;
- retire stale content instead of silently leaving it live.

## 14. Integrations and standards

- **SSO/SAML + SCIM** for enterprise identity;
- **LTI 1.3** to plug into corporate LMSs;
- **SCORM 1.2 / xAPI** for completion/statement interoperability;
- **HRIS** for role and team mapping;
- **Slack/Teams** for recommendations, reminders and approvals;
- **Jira/Confluence/Figma** deep links and evidence capture;
- **Calendar** for cohort and mentor sessions;
- **Webhooks/API** for custom enterprise reporting.

## 15. Metrics

### Learning metrics

- activation: first lesson within 7 days;
- weekly active learners;
- lesson completion and time-to-complete;
- recommendation apply rate;
- assessment pass rate and score distribution;
- evidence coverage per skill;
- skill gain pre/post;
- certification rate and recertification.

### Product metrics

- BRD quality score;
- acceptance-criteria coverage;
- NFR coverage;
- requirement rework rate;
- approval cycle time;
- PR first-pass CI rate;
- QA pass rate;
- handoff defects.

### Business metrics

- trial → paid conversion;
- Academy attach rate;
- expansion revenue;
- retention by learning cohort;
- certification revenue;
- enterprise deal influence;
- support cost per account.

## 16. Monetisation and packaging

| Tier | Includes |
| --- | --- |
| Free / Demo | resource library, one starter path, limited AI coach |
| Pro | full Academy, skill profile, templates, AI coach, portfolio |
| Team | manager dashboard, custom paths, playbooks, team analytics |
| Enterprise | SSO/SCIM, private content, LTI/xAPI, certification cohorts, success manager |
| Add-ons | certification exams, live cohorts, domain academies, content licensing |

Pricing should not be only per seat. Consider a base platform fee + active
learner seats + certification/add-on revenue. For agencies, price against
billable BA throughput.

## 17. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Content sprawl | narrow MVP, one path, strong governance |
| Copyright/licensing | link-first, written licences, attribution, legal review |
| “Learning theatre” | evidence-based assessment, real artefacts |
| AI coach hallucination | retrieval-only answers, citations, human escalation |
| Low engagement | in-flow moments, microlearning, manager reinforcement |
| Tool fatigue | one learning surface inside MyLittleBA, not another app |
| Certification credibility | rubrics, external reviewers, transparent policy |
| Maintenance cost | content ops owner, link monitor, retire stale content |
| Privacy | tenant isolation, consent, no training on customer data |
| Overbuilding | phase gates and explicit “not now” list |

## 18. Phased roadmap

### Phase 0 — Foundations (2–4 weeks)
- competency framework and skill keys;
- content contract and Prisma schema;
- 1 programme, 3 courses, 12 lessons, 30 curated resources;
- 6 templates and 3 rubrics;
- resource-library UI;
- no AI coach yet.

**Exit:** a BA can complete one path and produce evidence.

### Phase 1 — In-flow MVP (4–6 weeks)
- skill profile;
- recommendations in request, BRD and QA stages;
- “apply to artefact” actions;
- manager view v1;
- resource search and link health.

**Exit:** 30%+ of active users apply at least one recommendation.

### Phase 2 — Assessment and evidence (6–8 weeks)
- artefact assessments;
- portfolio;
- AI coach with citations;
- mentor review;
- certification pilot with 10–20 users.

**Exit:** first cohort certified; rubric reliability acceptable.

### Phase 3 — Team and enterprise (8–12 weeks)
- team skill heatmap;
- custom paths and playbooks;
- SSO/SCIM, LTI/xAPI;
- partner content;
- certification operations.

**Exit:** first paid Academy contract.

### Phase 4 — Adaptive academy (ongoing)
- adaptive paths;
- simulations;
- domain academies;
- marketplace;
- outcome-linked credentialing.

## 19. What not to build yet

- a full standalone LMS;
- live video hosting;
- a marketplace before supply and demand exist;
- SCORM/xAPI before enterprise demand is proven;
- hundreds of courses before one path proves engagement;
- AI-generated courses without human review;
- certification before rubric reliability;
- mobile native apps;
- social feeds or gamified leaderboards that reward activity over evidence.

## 20. First vertical slice

**Programme:** Requirements Excellence  
**Audience:** BAs and product people using MyLittleBA  
**Duration:** 3–4 hours across 5 modules

1. Problem before solution
2. From need to requirement
3. Gherkin and example mapping
4. Testable acceptance criteria and NFRs
5. Traceability and change

Includes:

- 15 lessons;
- 25 curated resources;
- 6 templates;
- 3 practice artefacts;
- 1 rubric-scored assessment;
- in-flow prompts in BRD and requirements;
- evidence from a real MyLittleBA request.

**Success test:** after the path, the same BA’s next BRD has more complete
acceptance criteria and NFR coverage, with less review rework.

## 21. Open decisions

1. Is the Academy a separate brand or part of MyLittleBA?
2. Which vertical is the first domain academy: SaaS, fintech, healthcare or agency?
3. Do we certify against MyLittleBA standards, partner with IIBA/PMI, or both?
4. Which content is owned vs licensed vs linked?
5. Is the primary buyer the BA, the BA manager, or L&D?
6. Do we charge per seat, per active learner, or as a platform add-on?
7. Do we support external LMS via LTI in year one or year two?
8. How much of the skill profile is visible to managers by default?
