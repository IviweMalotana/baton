# Design truth

MyLittleBA's design truth is derived from code, not from a design file. There is no
manual design editor: the only inputs are the repository (via a baseline) and a
request/user story (via a proposal).

## The four states

| Truth | Created by | Stored as |
| --- | --- | --- |
| **Current** | A repository baseline | `DesignVersion` (immutable graph snapshot) |
| **Proposed** | A request whose BRD is ready | `DesignProposal` based on a `DesignVersion` |
| **Affected** | Derived from proposed vs current | `DesignProposal.diffJson` |
| **Released** | Code that now contains the proposal's screens | `DesignProposal.status = "released"` |

## Current truth

`src/lib/design/graph.ts` builds a graph from the scanned knowledge model:
screens, routes, components, entities, APIs and modules. Each *changed* graph
records a new `DesignVersion`. The hash excludes `capturedAt`, so re-running a
baseline on unchanged code does not mint a version.

`/design` shows the current version, a structural screen walkthrough, the
tables, every request's proposal, and the version history.

## Proposed truth

When a BRD becomes ready, `design_proposal` is enqueued
(`src/lib/design/proposal.ts`). It:

1. takes the latest `DesignVersion` as the base,
2. sends the most relevant screens, the components and the request/BRD to the
   model,
3. stores proposed screens, component changes, flows and the diff, tagged with
   the model or `fallback`.

A proposal is re-runnable from the request page. Re-running records a new
version of the proposal; the latest one is the live proposed truth. A request
that predates the first baseline can generate its proposal from the request page.

If the model is unavailable, a deterministic fallback matches request words
against the code. When nothing matches it proposes one new screen rather than
inventing affected ones, and the UI labels it as a fallback.

## Released truth

Approving a proposal (`decideDesignProposal`) marks it `approved`. It becomes
`released` only when the code contains every new routed screen it proposed —
matched by route or by screen name against the current graph. A proposal with no
new routed screens cannot be proven landed, so it stays approved.

Release is checked on every baseline and on every design refresh.

## Refresh on push

The GitHub push webhook (`/api/webhooks/github`) re-syncs the requirements
index and enqueues a `design_refresh` job for each matching company. That job
re-scans the code graph, records a version only if the graph changed, and
releases any approved proposals whose screens are now present.

`design_refresh` is deliberately cheap: it does not spend AI on the design
system or the requirements corpus. The full baseline still does that.

## What this is not

- Not a design canvas. It will not replace Figma for visual exploration.
- Not pixel-accurate screenshots. The walkthrough is structure and states from
  the code.
- Figma, when connected, is a comparison source, not the source of truth.
