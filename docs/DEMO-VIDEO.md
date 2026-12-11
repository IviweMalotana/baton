# Demo video

A repeatable, genuine screen recording of the app — with narration. No generated
footage.

## What it is

- `scripts/seed-video-demo.ts` — idempotent demo workspace: company
  **Northwind Coffee**, two staged requests (one awaiting approval, one ready for
  dev), a code-derived design version and an approved design proposal, plus a
  connected Jira so the workspace reads like a real one.
- `scripts/demo-narration.json` — the voiceover script, one segment per chapter.
- `scripts/demo-voiceover.ts` — synthesizes each segment with a neural voice
  (Microsoft Edge TTS, no API key) and records its duration.
- `scripts/demo-video.ts` — Playwright recorder: signs in on a separate context
  (credentials never appear on screen), records at 1440×900, overlays chapter
  captions, holds each chapter for the length of its narration, and muxes the
  voiceover onto the silent cut.

Output:

- `tmp/demo-video/mylittleba-demo.mp4` — silent cut
- `tmp/demo-video/mylittleba-demo-voiced.mp4` — narrated cut
- `docs/assets/mylittleba-demo.mp4` — the version linked from the README

## Run

```bash
npm install --no-save msedge-tts ffmpeg-static ffprobe-static
npm run build
npx next start -H 127.0.0.1 -p 3100   # POSIX: npm start
npm run demo:seed
npm run demo:voiceover                # writes tmp/demo-video/vo/timings.json
APP_URL=http://127.0.0.1:3100 npm run demo:video
```

`DEMO_EMAIL` / `DEMO_PASSWORD` override the seeded credentials, `DEMO_VOICE`
overrides the voice (default `en-ZA-LukeNeural`). `CHROMIUM_PATH` points at a
browser if Playwright's is not in the default location.

Without the TTS step the recorder still runs and produces the silent cut; the
narration is optional and never blocks the recording.

## Notes

- The video shows the demo workspace only; the real workspace, tokens and Jira
  connections are never opened.
- Re-running the seed wipes and recreates only the `video-demo` company and
  `alex@northwind.test`.
- Recording is headless, so it can run on CI or a server.
- Voice: Microsoft Edge's neural TTS endpoint, called per segment. No key, no
  account; if the endpoint is unavailable the script exits before recording.
