# Demo video

A repeatable, genuine screen recording of the app. No generated footage.

## What it is

- `scripts/seed-video-demo.ts` — idempotent demo workspace: company
  **Northwind Coffee**, two staged requests (one awaiting approval, one ready for
  dev), a code-derived design version and an approved design proposal.
- `scripts/demo-video.ts` — Playwright recorder: signs in on a separate context
  (credentials never appear on screen), records at 1440×900, overlays chapter
  captions, and ends on a closing card.
- Output: `tmp/demo-video/mylittleba-demo.mp4` (and the raw `.webm`).

## Run

```bash
npm run build
npx next start -H 127.0.0.1 -p 3100   # POSIX: npm start
npm run demo:seed
APP_URL=http://127.0.0.1:3100 npm run demo:video
```

`DEMO_EMAIL` / `DEMO_PASSWORD` override the seeded credentials.
`CHROMIUM_PATH` points at a browser if Playwright's is not in the default
location.

## MP4 conversion

The recorder converts WebM → H.264 MP4 with `ffmpeg-static` when present (or a
system `ffmpeg` that has libx264). Install it without touching the app's
dependencies:

```bash
npm install --no-save ffmpeg-static
```

Without it the script keeps the WebM, which plays in Chrome, Edge and Firefox.

## Notes

- The video shows the demo workspace only; the real workspace, tokens and Jira
  connections are never opened.
- Re-running the seed wipes and recreates only the `video-demo` company and
  `alex@northwind.test`.
- Recording is headless, so it can run on CI or a server.
