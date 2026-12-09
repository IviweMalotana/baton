# Repository baseline

Baton should never start a workspace bare. This is the onboarding run that
reads the existing product once and records how the team already works, before
the first request.

## Trigger

- **Connections → Run baseline** (also the GitHub card's button).
- **Projects → Full baseline**.
- Automatically when Jira is connected and a GitHub default repo already exists.
- `scanCodebase` now starts this run instead of queueing two separate jobs.

The run is company-scoped and reads `Company.githubDefaultRepo`. It creates a
Project row for that repo when one does not exist. One active run per company;
starting again while one is queued/running returns the active run.

## Steps

| Step | What it does | Recorded in |
| --- | --- | --- |
| Scan | Routes, screens, APIs, components, Prisma entities, modules | `BaselineProfile.systemMapJson`, Project knowledge model |
| Design | Reads CSS/components/page markup, opens a PR with `design/components.md` + design requirements | `designSystemJson` (components, PR, doc excerpt) |
| Requirements | Reads the codebase and seeds the Gherkin corpus in a PR | `requirementsStyleJson`, requirements index |
| Jira | Reads project metadata and recent issues: issue types, statuses, summary style, description structure, acceptance criteria, story-point field | `jiraLanguageJson` |
| Style | Reads existing `requirements/**/*.feature`: categories, tags, scenarios, Given/When/Then and narrative usage | `requirementsStyleJson` |
| Summary | Writes the one-paragraph profile used by the UI | `BaselineProfile.summary` |

A failed step does not throw away the others. The run ends with the successful
steps recorded and the failure shown in the panel.

## Progress

`BaselineRun.stepsJson` is written after every transition. The client panel
(`BaselineProgress`) polls `/api/baseline/status` every 2.5 seconds and shows:

- a progress bar,
- each step with pending / running / done / failed / skipped,
- the current step's message,
- “This can take a few minutes. You can leave this page.”

The run lives in the database, so closing the tab does not stop it.

## How it changes later output

`baselinePrompt(companyId)` turns the profile into a bounded block and is added
to:

- the discovery interview's company context,
- the BRD prompt (via company context),
- the story agent,
- the planner.

It tells the agents to reuse the team's existing structure, terminology,
component rules, requirement categories/tags and Jira summary/description
conventions instead of inventing a new template.

## Prerequisites

- **GitHub OAuth:** `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, callback
  `<APP_URL>/api/oauth/github/callback`. The app cannot connect a repo without
  these. The admin page reports “GitHub OAuth · not configured”.
- A default repository selected in Settings.
- **Jira (optional):** connect it in Integrations. Without it the Jira step is
  skipped, not failed.

## Not in this run yet

This baseline records the system map, design system, requirements style and
Jira language. It does **not** generate a clickable prototype, full UML suite
or story backlog for the entire existing codebase. Those remain per-request
artefacts.

The next extension is a baseline artefact pack: use the scanned routes/screens
to generate architecture/ERD/journey diagrams, a screen inventory and an
epic/story map for the existing product. That is a separate feature, not part
of this learning pass.
