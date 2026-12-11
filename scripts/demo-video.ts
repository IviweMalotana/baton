/**
 * Record a scripted walkthrough of MyLittleBA against a seeded demo workspace.
 *
 * Prerequisites: a local production build running (see README) and
 * `npx tsx scripts/seed-video-demo.ts` having created the demo data.
 *
 * Run: APP_URL=http://127.0.0.1:3100 npx tsx scripts/demo-video.ts
 * Output: tmp/demo-video/MyLittleBA-demo.mp4 (and the raw .webm beside it)
 */

import "./load-env";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, type Page } from "playwright-core";

const BASE = (process.env.APP_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const EMAIL = process.env.DEMO_EMAIL ?? "alex@northwind.test";
const PASSWORD = process.env.DEMO_PASSWORD ?? "demo-northwind-2026";
const OUT_DIR = path.join(process.cwd(), "tmp", "demo-video");

interface NarrationSegment {
  chapter: string;
  text: string;
  file: string;
  durationMs: number;
}

/** Narration timings produced by `scripts/demo-voiceover.ts`, when present. */
function loadNarration(): NarrationSegment[] {
  const file = path.join(OUT_DIR, "vo", "timings.json");
  if (!fs.existsSync(file)) return [];
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as NarrationSegment[];
  } catch {
    return [];
  }
}

let narration: NarrationSegment[] = [];
let recordStart = 0;
let chapterIndex = 0;
const timeline: Array<{ index: number; startMs: number }> = [];

function chromiumPath(): string {
  const candidates = [
    process.env.CHROMIUM_PATH,
    path.join(
      process.env.LOCALAPPDATA ?? "",
      "ms-playwright",
      "chromium-1234",
      "chrome-win64",
      "chrome.exe"
    ),
    path.join(
      process.env.LOCALAPPDATA ?? "",
      "ms-playwright",
      "chromium-1234",
      "chrome-win",
      "chrome.exe"
    ),
    "/opt/pw-browsers/chromium",
  ].filter(Boolean) as string[];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error("Chromium not found; set CHROMIUM_PATH.");
  return found;
}

function ffmpegPath(): string | null {
  const candidates = [
    path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg.exe"),
    path.join(
      process.env.LOCALAPPDATA ?? "",
      "ms-playwright",
      "ffmpeg-1011",
      "ffmpeg-win64.exe"
    ),
    "/usr/bin/ffmpeg",
    "ffmpeg",
  ];
  return candidates.find((candidate) => candidate === "ffmpeg" || fs.existsSync(candidate)) ?? null;
}

/** A caption bar at the bottom of the viewport, plus a soft focus mask. */
async function chapter(page: Page, title: string, body: string, holdMs = 4800): Promise<void> {
  const index = chapterIndex++;
  timeline.push({ index, startMs: Date.now() - recordStart });
  const vo = narration[index];
  const hold = vo ? Math.max(holdMs, vo.durationMs + 900) : holdMs;
  await page.evaluate(
    ({ title, body }) => {
      let el = document.getElementById("demo-caption");
      if (!el) {
        el = document.createElement("div");
        el.id = "demo-caption";
        el.style.cssText = [
          "position:fixed",
          "left:50%",
          "bottom:36px",
          "transform:translateX(-50%)",
          "z-index:2147483647",
          "max-width:760px",
          "background:rgba(17,17,17,0.94)",
          "color:#fff",
          "padding:16px 22px",
          "border-left:3px solid #c8a96a",
          "font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif",
          "box-shadow:0 18px 50px rgba(0,0,0,0.35)",
          "pointer-events:none",
          "transition:opacity .25s ease",
        ].join(";");
        document.body.appendChild(el);
      }
      el.innerHTML =
        `<div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#c8a96a;margin-bottom:6px">MyLittleBA</div>` +
        `<div style="font-size:16px;font-weight:600;line-height:1.3;margin-bottom:4px">${title}</div>` +
        `<div style="font-size:13px;line-height:1.5;color:#cfcfcf">${body}</div>`;
      el.style.opacity = "1";
    },
    { title, body }
  );
  await page.waitForTimeout(700);
  await page.waitForTimeout(hold);
}

/** Record a narrated beat without changing the caption (used for the end card). */
async function beat(page: Page, fallbackMs: number): Promise<void> {
  const index = chapterIndex++;
  timeline.push({ index, startMs: Date.now() - recordStart });
  const vo = narration[index];
  await page.waitForTimeout(vo ? vo.durationMs + 900 : fallbackMs);
}

async function focus(page: Page, selector: string): Promise<void> {
  await page.evaluate((selector) => {
    const el = document.querySelector(selector) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const prev = el.getAttribute("style") ?? "";
    el.setAttribute("data-demo-prev", prev);
    el.style.outline = "2px solid #c8a96a";
    el.style.outlineOffset = "4px";
    el.style.transition = "outline-color .3s ease";
    setTimeout(() => {
      el.style.outline = "2px solid transparent";
    }, 2200);
  }, selector);
  await page.waitForTimeout(900);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  narration = loadNarration();
  if (narration.length > 0) {
    console.log(`narration: ${narration.length} segment(s), voiceover will be muxed`);
  }
  const executablePath = chromiumPath();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  // Sign in once without recording so the video never shows credentials.
  const authContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const authPage = await authContext.newPage();
  await authPage.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await authPage.fill('input[name="email"]', EMAIL);
  await authPage.fill('input[name="password"]', PASSWORD);
  await Promise.all([
    authPage.waitForURL(/\/dashboard/, { timeout: 20000 }),
    authPage.click('button[type="submit"]'),
  ]);
  const storage = await authContext.storageState();
  await authContext.close();

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    storageState: storage,
    recordVideo: { dir: OUT_DIR, size: { width: 1440, height: 900 } },
  });
  const page = await context.newPage();
  const video = page.video();
  recordStart = Date.now();

  // 1. Agent room
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await chapter(
    page,
    "The agent room",
    "Every BA agent is one click away. No blank prompt: each runs from an editable brief."
  );


  // 2. Requests
  await page.goto(`${BASE}/requests`, { waitUntil: "networkidle" });
  await chapter(
    page,
    "One request, one pipeline",
    "A stakeholder request moves from discovery to an approved brief, a spec, and a team-ready plan."
  );


  // 3. BRD
  const requestLink = page
    .locator('a[href^="/requests/"]')
    .filter({ hasText: /Wholesale reorder/i })
    .first();
  await requestLink.click();
  await page.waitForLoadState("networkidle");
  await chapter(
    page,
    "A brief, not a blank page",
    "Discovery freezes what the stakeholder actually said, then the BRD is written in plain language."
  );
  await focus(page, ".card");


  await page.getByText("Business Requirements (BRD)").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await chapter(
    page,
    "Acceptance criteria you can test",
    "Gherkin scenarios and explicit criteria travel with the brief into Jira and QA."
  );


  // 4. Design truth / proposal
  await page.getByText("Design proposal").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await chapter(
    page,
    "The design truth",
    "MyLittleBA derives the real screens and components from the code, then proposes what this request changes."
  );


  await page.goto(`${BASE}/design`, { waitUntil: "networkidle" });
  await chapter(
    page,
    "Current truth, from the code",
    "Every screen and state, derived from the code. Read-only by design: no manual drift."
  );

  await page.evaluate(() => window.scrollBy({ top: 420, behavior: "smooth" }));


  // 5. Delivery
  await page.goto(`${BASE}/requests`, { waitUntil: "networkidle" });
  const artworkLink = page
    .locator('a[href^="/requests/"]')
    .filter({ hasText: /Artwork/i })
    .first();
  if ((await artworkLink.count()) > 0) {
    await artworkLink.click();
  } else {
    await page.locator('a[href^="/requests/"]').nth(1).click();
  }
  await page.waitForLoadState("networkidle");
  await page.getByText("Delivery team").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await chapter(
    page,
    "A team-ready plan",
    "Thirteen delivery tasks with dependencies, validated by the BA before anything is built."
  );


  // 6. Closing card
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    const card = document.createElement("div");
    card.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483647",
      "background:#0f0f0f",
      "color:#fff",
      "display:flex",
      "flex-direction:column",
      "align-items:center",
      "justify-content:center",
      "gap:14px",
      "font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif",
    ].join(";");
    card.innerHTML = `
      <div style="font-size:13px;letter-spacing:.32em;text-transform:uppercase;color:#c8a96a">MyLittleBA</div>
      <div style="font-size:38px;font-weight:600;letter-spacing:-0.02em">A senior BA, on tap.</div>
      <div style="font-size:15px;color:#bdbdbd">Specs, stories, UML, UX, plan, QA and handover — from the code and the request.</div>
      <div style="margin-top:18px;font-size:13px;color:#8f8f8f">app.bedifferentpackaging.com</div>
    `;
    document.body.appendChild(card);
  });
  await page.waitForTimeout(300);
  await beat(page, 4200);

  await context.close();
  await browser.close();

  const webm = video ? await video.path() : null;
  if (!webm || !fs.existsSync(webm)) throw new Error("No video was produced.");

  const mp4 = path.join(OUT_DIR, "mylittleba-demo.mp4");
  const ffmpeg = ffmpegPath();
  if (ffmpeg) {
    const result = spawnSync(
      ffmpeg,
      [
        "-y",
        "-i",
        webm,
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        mp4,
      ],
      { encoding: "utf8" }
    );
    if (result.status !== 0) {
      console.warn("[video] ffmpeg failed, keeping the webm only:");
      console.warn((result.stderr ?? "").split("\n").slice(-6).join("\n"));
    }
  }

  console.log(`webm: ${webm}`);
  if (fs.existsSync(mp4)) console.log(`mp4:  ${mp4}`);

  // Mux the narration onto the silent cut.
  if (ffmpeg && narration.length > 0 && fs.existsSync(mp4)) {
    const voiced = path.join(OUT_DIR, "mylittleba-demo-voiced.mp4");
    const inputs = ["-i", mp4];
    const filters: string[] = [];
    narration.forEach((segment, index) => {
      const mark = timeline.find((entry) => entry.index === index);
      const delay = Math.max(0, mark?.startMs ?? 0);
      inputs.push("-i", segment.file);
      filters.push(`[${index + 1}:a]adelay=${delay}|${delay}[a${index}]`);
    });
    const mix = `${narration.map((_, index) => `[a${index}]`).join("")}amix=inputs=${narration.length}:duration=longest:dropout_transition=0:normalize=0[aout]`;
    const result = spawnSync(
      ffmpeg,
      [
        "-y",
        ...inputs,
        "-filter_complex",
        `${filters.join(";")};${mix}`,
        "-map",
        "0:v",
        "-map",
        "[aout]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-movflags",
        "+faststart",
        voiced,
      ],
      { encoding: "utf8" }
    );
    if (result.status === 0) console.log(`voiced: ${voiced}`);
    else {
      console.warn("[video] voiceover mux failed:");
      console.warn((result.stderr ?? "").split("\n").slice(-6).join("\n"));
    }
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
