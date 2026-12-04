# Diagrams and design context

Baton attaches the pictures to the brief. When a request reaches the delivery
team, five diagrams are generated and stored with it, then carried into the
builder prompt and the pull request.

## The five diagrams

| Kind | Purpose | Mermaid root |
| --- | --- | --- |
| `process` | End-to-end flow from trigger to release, including the rework loop | `flowchart TD` |
| `bpmn` | Swimlanes across customer, BA, delivery and operations | `flowchart LR` + `subgraph` |
| `state` | Feature/request lifecycle states and named transitions | `stateDiagram-v2` |
| `architecture` | Interface, API, data store, reused components and integrations | `flowchart LR` |
| `cross-org` | Departments affected by the release and the training/SOP/comms change each needs | `flowchart TD` |

Output is **Mermaid source**, not an image. It renders natively in GitHub, Jira,
Confluence and most docs tools, it diffs like code, and the BA can edit it by
hand. The same source is embedded in the pull-request body under `### Diagrams`.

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
  fallbacks are written for all five kinds and marked `model = "fallback"`;
- sources are sanitised: fences stripped, `<script>`/`javascript:` rejected,
  length capped at 8,000 characters;
- only the five known kinds are accepted, one row per kind per request.

## Design updates

The UX and frontend tasks already receive the same design baseline and company
assets. After a branch merges, re-run **Extract design** from Projects so the
component and screen baseline reflects what was shipped; diagrams generated
after that will use the new components.

Generating a prototype from the brief is not built yet. The prototype URL and
screenshots are first-class assets today, and they are injected into the UX,
copy, frontend and diagram prompts.

## Implementation

- `src/lib/agents/diagrams.ts` — kinds, fallbacks, sanitising, model call,
  persistence, notes.
- `Diagram` model — `companyId`, `requestId`, `kind`, `title`, `source`,
  `notes`, `model`.
- Orchestrator — generates the suite during team planning; regenerates if a
  request has none before building.
- Request page — **Diagrams** and **Design context** panels.
