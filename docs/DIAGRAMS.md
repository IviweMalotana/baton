# Diagrams and design context

MyLittleBA attaches the pictures to the brief. When a request reaches the delivery
team, a diagram suite is generated and stored with it, then carried into the
handover pack.

## The twelve diagrams

| Kind | Purpose | Mermaid root |
| --- | --- | --- |
| `process` | End-to-end flow from trigger to release, including the rework loop | `flowchart TD` |
| `journey` | The user's stages and where the experience is weakest | `journey` |
| `bpmn` | Swimlanes across customer, BA, delivery and operations | `flowchart LR` + `subgraph` |
| `state` | Feature/request lifecycle states and named transitions | `stateDiagram-v2` |
| `sequence` | Who calls whom, in order, including the response path | `sequenceDiagram` |
| `erd` | Entities, keys and cardinality for the records involved | `erDiagram` |
| `class` | Objects, attributes and their relationships | `classDiagram` |
| `architecture` | Interface, API, data store, reused components and integrations | `flowchart LR` |
| `org` | Reporting lines and the teams that own or receive the change | `flowchart TD` |
| `capability` | What the business does, grouped by domain | `flowchart TD` |
| `mindmap` | A one-page scope tree the BA can trim with the requester | `mindmap` |
| `cross-org` | Departments affected and the training/SOP/comms change each needs | `flowchart TD` |

Output is **Mermaid source**, not an image. It renders natively in GitHub, Jira,
Confluence and most docs tools, it diffs like code, and the BA can edit it by
hand or ask the model to change it.

## Where the context comes from

- the approved BRD narrative and acceptance criteria;
- the implementation plan steps;
- the project's design baseline: `UiComponent` names, `Screen` names and the
  active company assets (`prototype`, `component`, `design-rule`, `screenshot`);
- the target repository and connected integrations.

This keeps the architecture view honest: it only names components that exist in
the workspace's design baseline or are explicitly added by the model.

## Failure behaviour

Diagram generation is not allowed to block delivery:

- if the model is unavailable or returns invalid Mermaid, deterministic
  fallbacks are written for every kind and marked `model = "fallback"`;
- sources are sanitised: fences stripped, `<script>`/`javascript:` rejected,
  length capped at 8,000 characters;
- only the known kinds are accepted, one row per kind per request.

## Editing

Each diagram is editable in place on the request page:

- **Save** stores the source as a new version and keeps the old one;
- **Apply with AI** rewrites it from an instruction, starting from the current
  source, and stores the result as a new version;
- **History** lists every version and can restore any of them.

Prompt-started agents (UML, Process) can also be asked for specific diagrams
from the home ring; their answer includes Mermaid source the BA can paste into
an existing diagram or a new one.

## Design updates

The UX and frontend tasks already receive the same design baseline and company
assets. After a branch merges, re-run **Extract design** from Projects so the
component and screen baseline reflects what was shipped; diagrams generated
after that will use the new components.

## Implementation

- `src/lib/agents/diagrams.ts` — kinds, fallbacks, sanitising, model call,
  persistence, notes.
- `Diagram` model — `companyId`, `requestId`, `kind`, `title`, `source`,
  `notes`, `model`.
- Orchestrator — generates the suite during team planning.
- Request page — **Diagrams** and **Design context** panels.
