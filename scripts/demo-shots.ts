/**
 * Capture the README/social screenshots from the seeded demo workspace.
 *
 * Prerequisite: the app is running and `scripts/seed-video-demo.ts` has run.
 *
 * Run: APP_URL=http://127.0.0.1:3100 npx tsx scripts/demo-shots.ts
 */

import "./load-env";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = (process.env.APP_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const EMAIL = process.env.DEMO_EMAIL ?? "alex@northwind.test";
const PASSWORD = process.env.DEMO_PASSWORD ?? "demo-northwind-2026";
const OUT = path.join(process.cwd(), "docs", "assets");

function chromiumPath(): string {
  const candidates = [
    process.env.CHROMIUM_PATH,
    path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright", "chromium-1234", "chrome-win64", "chrome.exe"),
    path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright", "chromium-1234", "chrome-win", "chrome.exe"),
    "/opt/pw-browsers/chromium",
  ].filter(Boolean) as string[];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error("Chromium not found; set CHROMIUM_PATH.");
  return found;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();

  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 20000 }),
    page.click('button[type="submit"]'),
  ]);

  const shot = async (name: string) => {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log("shot", name);
  };

  await page.waitForTimeout(1200);
  await shot("dashboard");

  await page.goto(`${BASE}/requests`, { waitUntil: "networkidle" });
  await shot("requests");

  // BRD request
  await page
    .locator('a[href^="/requests/"]')
    .filter({ hasText: /Wholesale reorder/i })
    .first()
    .click();
  await page.waitForLoadState("networkidle");
  await page.getByText("Business Requirements (BRD)").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot("brd");

  await page.getByText("Design proposal").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot("design-proposal");

  await page.goto(`${BASE}/design`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await shot("design-truth");

  // Delivery team on the second request
  await page.goto(`${BASE}/requests`, { waitUntil: "networkidle" });
  await page
    .locator('a[href^="/requests/"]')
    .filter({ hasText: /Artwork approvals/i })
    .first()
    .click();
  await page.waitForLoadState("networkidle");
  await page.getByText("Delivery team").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await shot("delivery-team");

  // Social preview card (1280x640)
  const card = await context.newPage();
  await card.setViewportSize({ width: 1280, height: 640 });
  await card.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;height:640px;background:#0f0f0f;color:#fff;
    font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
    display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden}
    .grid{position:absolute;inset:0;background-image:
      linear-gradient(#1c1c1c 1px,transparent 1px),
      linear-gradient(90deg,#1c1c1c 1px,transparent 1px);
      background-size:64px 64px;opacity:.5}
    .wrap{position:relative;max-width:980px;padding:0 56px}
    .brand{font-size:15px;letter-spacing:.22em;text-transform:uppercase;color:#c8a96a;margin-bottom:28px}
    h1{font-size:64px;line-height:1.05;letter-spacing:-0.03em;margin:0 0 22px;font-weight:600}
    p{font-size:22px;line-height:1.45;color:#bdbdbd;margin:0;max-width:760px}
    .meta{position:absolute;right:56px;bottom:44px;font-size:14px;color:#8f8f8f}
    .accent{position:absolute;left:0;top:0;width:100%;height:4px;background:#c8a96a}
  </style></head><body>
    <div class="grid"></div><div class="accent"></div>
    <div class="wrap">
      <div class="brand">MyLittleBA</div>
      <h1>Your little BA,<br/>on tap.</h1>
      <p>Turn a stakeholder request into an approved brief, user stories, diagrams, UX and a plan the team can build.</p>
    </div>
    <div class="meta">mylittleba.com</div>
  </body></html>`);
  await card.waitForTimeout(400);
  await card.screenshot({ path: path.join(OUT, "social-preview.png") });
  console.log("shot social-preview");

  await browser.close();
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
