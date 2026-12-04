# Prototypes

Every request gets a clickable prototype alongside the diagrams, so a
stakeholder can react to the change before anyone builds it.

## How it works

1. During team planning, `runPrototype` receives the approved BRD, the plan and
   the design baseline (components, screens, prototype/screenshot/component/
   design-rule assets).
2. The UX role produces **one self-contained HTML file** — inline CSS and
   vanilla JS only.
3. The file is sanitised and stored on `Prototype` (one per request).
4. The request page embeds it in a sandboxed iframe; the raw file is served from
   `/api/prototypes/[id]` to the owning workspace only.

## Safety

Model HTML is untrusted:

- served with `Content-Security-Policy: default-src 'none'; script-src
  'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'self'`;
- embedded with `sandbox="allow-scripts allow-forms"` and **no**
  `allow-same-origin`, so it cannot read cookies or storage;
- external scripts, stylesheets, images, `<iframe>`, `fetch`, `XMLHttpRequest`,
  `WebSocket`, `@import` and `window.top` access are stripped;
- capped at 80,000 characters.

## Fallback

Without an AI provider, a deterministic wireframe is generated: tabbed screens,
a search field, primary/ghost actions, empty/error/loading states and the
acceptance criteria as checkboxes. It is honest about being a fallback.

## Not built yet

- generating a prototype from a Figma file or writing back to Figma;
- linking prototype screens to components in the design baseline;
- letting a stakeholder comment directly on a prototype.
