import { promises as fs } from "fs";
import path from "path";
import http from "http";
import https from "https";
import type { Browser, Page, Locator } from "playwright-core";
import { completeJson, aiReady } from "../ai/text";
import { features } from "../env";
import { CHROMIUM_LAUNCH, chromiumExecutablePath } from "./chromium";
import { hasBrowserAuth, signIn, type BrowserAuth } from "./browser";

/**
 * A small LLM-driven browser executor: given a natural-language scenario and a
 * base URL, the configured model (DeepSeek by default) plans a concrete list of
 * browser steps, and Playwright performs them like a human would (navigate,
 * click, type, assert). Returns a
 * pass/fail verdict with the steps taken and a screenshot.
 *
 * This is the shared primitive behind the acceptance tester, the bug-fix
 * reviewer, and the regression sweep.
 */

export interface BrowserStep {
  action: "goto" | "click" | "fill" | "expectText" | "expectNoError";
  target?: string; // path for goto; human-visible label/text otherwise
  value?: string; // text to type for fill
}

export interface ScenarioResult {
  scenario: string;
  passed: boolean;
  detail: string;
  steps: string[]; // human-readable log of what was attempted
  consoleErrors: string[];
  screenshot: string | null;
  /**
   * True when the executor could not run the scenario at all (no steps, browser
   * launch failure, sign-in failure). Distinct from an assertion failure, which
   * means the scenario really ran and the expected behaviour was absent.
   */
  infraFailure?: boolean;
}

const PLAN_SYSTEM = `You convert a single test scenario into concrete browser steps a tool will
execute with Playwright against a web app. Use ONLY human-visible text for
targets — button labels, link text, field labels or placeholders, and visible
copy to assert. Do not use CSS/XPath selectors.

Allowed actions:
- goto     { "action":"goto", "target":"/path" }
- click    { "action":"click", "target":"Visible button or link text" }
- fill     { "action":"fill", "target":"Field label or placeholder", "value":"text" }
- expectText { "action":"expectText", "target":"Text that should be visible" }
- expectNoError { "action":"expectNoError" }

CRITICAL: for goto, use ONLY paths from the provided "Known routes" list —
NEVER invent or guess a path. If the page you need isn't in the list, goto "/"
and navigate to it by clicking visible links.

Reply with a single JSON object only: { "steps": BrowserStep[] }.
Start with a goto. Keep it under 10 steps. End with at least one expectText or
expectNoError that captures the scenario's "Then".`;

/**
 * Discover the app's REAL routes by fetching its pages and extracting same-site
 * hrefs (one level deep from "/"). This grounds the step planner so it can't
 * invent paths like "/sign-in" when the app's route is "/login".
 */
export async function discoverRoutes(baseUrl: string): Promise<string[]> {
  const routes = new Set<string>(["/"]);
  const html = await fetchHtml(baseUrl).catch(() => "");
  for (const m of html.matchAll(/href="(\/[^"#?]*)"/g)) {
    const p = m[1];
    if (!p.startsWith("/_next") && !p.startsWith("//")) routes.add(p.replace(/\/+$/, "") || "/");
  }
  // One level deep: fetch each discovered page for routes not linked from "/".
  for (const r of [...routes].slice(0, 8)) {
    if (r === "/") continue;
    const page = await fetchHtml(`${baseUrl.replace(/\/+$/, "")}${r}`).catch(() => "");
    for (const m of page.matchAll(/href="(\/[^"#?]*)"/g)) {
      const p = m[1];
      if (!p.startsWith("/_next") && !p.startsWith("//")) routes.add(p.replace(/\/+$/, "") || "/");
    }
  }
  return [...routes].slice(0, 30);
}

/** Minimal GET over node http/https (no fetch — see ai/text.ts for why). */
function fetchHtml(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === "http:" ? http : https;
    const req = mod.get(
      { host: u.hostname, port: u.port || undefined, path: u.pathname || "/", timeout: 10000 },
      (res: http.IncomingMessage) => {
        if ((res.statusCode ?? 0) >= 400) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (body += c));
        res.on("end", () => resolve(body));
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}

async function planSteps(scenario: string, baseUrl: string): Promise<BrowserStep[]> {
  const routes = await discoverRoutes(baseUrl);
  const json = await completeJson({
    system: PLAN_SYSTEM,
    user: `Base URL: ${baseUrl}

Known routes in this app (the ONLY valid goto targets):
${routes.join("\n")}

Scenario:
${scenario}

Return the steps as JSON.`,
    maxTokens: 900,
  });
  const steps = Array.isArray(json.steps) ? (json.steps as BrowserStep[]) : [];
  // Enforce grounding: a goto to an unknown path is redirected to "/" so the
  // scenario navigates by visible links instead of 404ing.
  const known = new Set(routes);
  for (const s of steps) {
    if (s.action === "goto" && s.target && !s.target.startsWith("http")) {
      const clean = ("/" + s.target.replace(/^\/+/, "")).replace(/\/+$/, "") || "/";
      if (!known.has(clean)) s.target = "/";
    }
  }
  return steps.filter((s) => s && typeof s.action === "string").slice(0, 12);
}

/** Whether the executor can run for real (needs a key to plan the steps). */
export function canDriveBrowser(): boolean {
  return Boolean(features.ai && aiReady());
}

export async function runScenario(
  baseUrl: string,
  scenario: string,
  requestId: string,
  tag: string,
  auth?: BrowserAuth | null
): Promise<ScenarioResult> {
  const log: string[] = [];
  const consoleErrors: string[] = [];
  let browser: Browser | null = null;

  try {
    const steps = await planSteps(scenario, baseUrl);
    if (steps.length === 0) throw new Error("No steps planned");

    // Lazy import so playwright-core isn't pulled into the server startup graph.
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({
      ...CHROMIUM_LAUNCH,
      executablePath: chromiumExecutablePath(),
    });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200));
    });
    page.on("pageerror", (e) => consoleErrors.push(String(e).slice(0, 200)));

    // Sign in before running the scenario when the company configured a test
    // account. Failure here is an infrastructure failure, not evidence that the
    // scenario's expected behaviour is broken.
    if (hasBrowserAuth(auth)) {
      log.push("Sign in with the configured test account");
      const signin = await signIn(page, baseUrl, auth);
      log.push(...signin.steps);
      if (!signin.ok) {
        const screenshot = await capture(page, requestId, `${tag}-auth`);
        return {
          scenario,
          passed: false,
          detail: `Could not establish a signed-in session: ${
            signin.error ?? "unknown sign-in failure"
          }`,
          steps: log,
          consoleErrors,
          screenshot,
          infraFailure: true,
        };
      }
    }

    let failed: string | null = null;
    for (const step of steps) {
      try {
        await runStep(page, baseUrl, step, consoleErrors);
        log.push(describe(step));
      } catch (err) {
        failed = `${describe(step)} → ${(err as Error).message}`;
        log.push(`✗ ${failed}`);
        break;
      }
    }

    const screenshot = await capture(page, requestId, tag);
    const passed = failed === null;
    return {
      scenario,
      passed,
      detail: passed ? "All steps and assertions passed." : failed!,
      steps: log,
      consoleErrors,
      screenshot,
    };
  } catch (err) {
    // Planning or browser startup failed: we did NOT observe the app, so this
    // must never be reported as a reproduction/pass.
    return {
      scenario,
      passed: false,
      detail: `Could not run scenario: ${(err as Error).message}`,
      steps: log,
      consoleErrors,
      screenshot: null,
      infraFailure: true,
    };
  } finally {
    await browser?.close().catch(() => null);
  }
}

async function runStep(
  page: Page,
  baseUrl: string,
  step: BrowserStep,
  consoleErrors: string[]
): Promise<void> {
  const T = 8000;
  switch (step.action) {
    case "goto": {
      const url = (step.target ?? "/").startsWith("http")
        ? step.target!
        : baseUrl.replace(/\/+$/, "") + "/" + (step.target ?? "").replace(/^\/+/, "");
      const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
      if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()} at ${url}`);
      return;
    }
    case "click":
      await (await clickTarget(page, step.target ?? "")).click({ timeout: T });
      await page.waitForLoadState("domcontentloaded").catch(() => null);
      return;
    case "fill":
      await (await fillTarget(page, step.target ?? "")).fill(step.value ?? "", { timeout: T });
      return;
    case "expectText":
      await page
        .getByText(step.target ?? "", { exact: false })
        .first()
        .waitFor({ state: "visible", timeout: T });
      return;
    case "expectNoError":
      if (consoleErrors.length > 0) throw new Error(`${consoleErrors.length} console/page error(s)`);
      return;
  }
}

// Prefer interactive elements (buttons/links) so we don't accidentally "click"
// a heading or paragraph that merely contains the same text.
async function clickTarget(page: Page, name: string): Promise<Locator> {
  const interactive = page
    .getByRole("button", { name, exact: false })
    .or(page.getByRole("link", { name, exact: false }));
  if ((await interactive.count()) > 0) return interactive.first();
  return page.getByText(name, { exact: false }).first();
}

function fillTarget(page: Page, name: string): Promise<Locator> {
  const field = page
    .getByLabel(name, { exact: false })
    .or(page.getByPlaceholder(name, { exact: false }))
    .or(page.getByRole("textbox", { name, exact: false }));
  return Promise.resolve(field.first());
}

function describe(s: BrowserStep): string {
  switch (s.action) {
    case "goto":
      return `Navigate to ${s.target ?? "/"}`;
    case "click":
      return `Click "${s.target}"`;
    case "fill":
      // Never echo the typed value: it can be a credential or other PII and
      // these descriptions are persisted in the pipeline audit trail.
      return `Type into "${s.target}"`;
    case "expectText":
      return `Expect to see "${s.target}"`;
    case "expectNoError":
      return "Expect no errors";
  }
}

async function capture(page: Page, requestId: string, tag: string): Promise<string | null> {
  try {
    const safe = tag.replace(/[^a-z0-9-]/gi, "_");
    const dir = path.join(process.cwd(), "public", "artifacts", requestId);
    await fs.mkdir(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, `${safe}.png`), fullPage: true });
    return `/artifacts/${requestId}/${safe}.png`;
  } catch {
    return null;
  }
}
