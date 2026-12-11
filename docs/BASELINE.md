# Repository baseline

MyLittleBA should never start a workspace bare. This is the onboarding run that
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
| Figma | Reads the company/project Figma file: components, styles, frames and prototype link | `figmaJson` |
| Requirements | Reads the codebase and seeds the Gherkin corpus in a PR | `requirementsStyleJson`, requirements index |
| Jira | Reads project metadata and recent issues: issue types, statuses, summary style, description structure, acceptance criteria, story-point field | `jiraLanguageJson` |
| Style | Reads existing `requirements/**/*.feature`: categories, tags, scenarios, Given/When/Then and narrative usage | `requirementsStyleJson` |
| Summary | Writes the one-paragraph profile used by the UI | `BaselineProfile.summary` |

A failed step does not throw away the others. The run ends with the successful
steps recorded and the failure shown in the panel.

## Company and project layers

The profile is layered, like the connections:

- **Company profile** (`projectId = null`): shared accounts, default repo, Jira
  workflow conventions, default Figma file, shared design system/brand.
- **Project profile** (`projectId = <id>`): the project's repo, Jira project key,
  Figma file, components/screens and requirements corpus.

`resolveBaselineProfile(companyId, projectId)` merges company first and project
second, so a product overrides the shared defaults without duplicating them.
Discovery, BRD, stories and planning all receive the resolved profile.

Connections configures the company accounts; the project form configures the
repo, Jira key and Figma file per product.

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
- **Figma (optional):** connect a company-level personal access token and a
  default file in Connections; override the file per project. Without it the
  Figma step is skipped, not failed.

## Not in this run yet

This baseline records the system map, design system, Figma components/styles/
frames, requirements style and Jira language. It does **not** render Figma
frames into a new clickable prototype; it records the existing prototype link
when one is supplied. Screen-image capture and a generated click-through gallery
are the next extension.
