import { promises as fs } from "fs";
import path from "path";
import type { Browser, Page } from "playwright-core";
import { CHROMIUM_LAUNCH, chromiumExecutablePath } from "./chromium";
import { assertPublicHttpUrl } from "../net/safe-url";
import type { AgentContext } from "./types";

/**
 * Real browser automation for the UX-check agent. We launch Chromium, drive it
 * to the target URL, and collect observable signals (HTTP status, console/page
 * errors, error-like page text) plus a screenshot artifact.
 *
 * This is deliberately a *general* reproduction pass rather than a full
 * autonomous repro agent: it produces real, honest evidence about the page the
 * bug was reported on. The LLM-driven replay lives in `browserAgent.ts`.
 *
 * Both browser engines share the optional sign-in helper at the bottom of this
 * file so authenticated pages can be exercised. Company test credentials are
 * decrypted by the orchestrator, passed through `AgentContext`, and filled
 * directly into the page — they are never logged or sent to a model.
 */

export interface BrowserObservation {
  url: string;
  ok: boolean;
  status: number | null;
  title: string | null;
  consoleErrors: string[];
  pageErrors: string[];
  errorTextFound: boolean;
  screenshotWebPath: string | null;
  steps: string[];
  error?: string;
}

const ERROR_TEXT = [
  "internal server error",
  "something went wrong",
  "unexpected error",
  "application error",
  "500",
  "does not exist",
  "not found",
];

/**
 * Optional sign-in credentials for authenticated checks. Built from the
 * company's Settings; `password` must never leave the server process.
 */
export interface BrowserAuth {
  /** Path (or absolute URL) of the app's sign-in page. Defaults to "/login". */
  loginPath?: string | null;
  email?: string | null;
  password?: string | null;
}

export interface SignInOutcome {
  /** False when no credentials were configured (anonymous browsing). */
  attempted: boolean;
  ok: boolean;
  /** Human-readable audit trail. Deliberately contains no secrets. */
  steps: string[];
  error?: string;
}

/** True when the company configured a test account to sign in with. */
export function hasBrowserAuth(auth: BrowserAuth | null | undefined): boolean {
  return Boolean(auth?.email && auth?.password);
}

/**
 * Project an `AgentContext` onto the auth shape the browser helpers need.
 * Returns undefined when no credential pair is configured, so anonymous checks
 * keep working.
 */
export function browserAuthFromContext(
  ctx: Pick<AgentContext, "appLoginPath" | "appTestEmail" | "appTestPassword">
): BrowserAuth | undefined {
  if (!ctx.appTestEmail || !ctx.appTestPassword) return undefined;
  return {
    loginPath: ctx.appLoginPath ?? "/login",
    email: ctx.appTestEmail,
    password: ctx.appTestPassword,
  };
}

/** Save a full-page screenshot under /public/artifacts/<requestId>/<name>.png. */
async function screenshot(
  page: Page,
  requestId: string,
  name: string
): Promise<string | null> {
  try {
    const safe = name.replace(/[^a-z0-9-]/gi, "_");
    const dir = path.join(process.cwd(), "public", "artifacts", requestId);
    await fs.mkdir(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, `${safe}.png`), fullPage: true });
    return `/artifacts/${requestId}/${safe}.png`;
  } catch {
    return null;
  }
}

export async function reproduceInBrowser(
  targetUrl: string,
  requestId: string,
  auth?: BrowserAuth | null
): Promise<BrowserObservation> {
  const steps: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  let browser: Browser | null = null;

  try {
    steps.push("Launch headless Chromium");
    // Import playwright-core lazily so it is NOT loaded at server boot (keeps
    // startup fast and low-memory; the browser is only needed on demand).
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({
      ...CHROMIUM_LAUNCH,
      executablePath: chromiumExecutablePath(),
    });

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, // mobile-ish, matches many reports
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 MyLittleBA-UXCheck",
    });
    const page = await context.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text().slice(0, 300));
    });
    page.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 300)));

    // Establish a session first when a test account is configured. If we
    // cannot sign in we stop and say so — pretending to observe an
    // authenticated page would produce misleading evidence.
    if (hasBrowserAuth(auth)) {
      steps.push("Establish a signed-in session before observing the page");
      const signin = await signIn(page, targetUrl, auth);
      steps.push(...signin.steps);
      if (!signin.ok) {
        const screenshotWebPath = await screenshot(page, requestId, "repro");
        return {
          url: targetUrl,
          ok: false,
          status: null,
          title: null,
          consoleErrors,
          pageErrors,
          errorTextFound: false,
          screenshotWebPath,
          steps,
          error: `Could not sign in: ${signin.error ?? "unknown sign-in failure"}`,
        };
      }
    }

    steps.push(`Navigate to ${targetUrl}`);
    // SSRF guard: the target is tenant-configured. Check before navigation and
    // again after redirects, since a public host can redirect to an internal one.
    try {
      await assertPublicHttpUrl(targetUrl);
    } catch (error) {
      return {
        url: targetUrl,
        ok: false,
        status: null,
        title: null,
        consoleErrors,
        pageErrors,
        errorTextFound: false,
        screenshotWebPath: null,
        steps,
        error: `Refused to open ${targetUrl}: ${(error as Error).message}`,
      };
    }
    const response = await page.goto(targetUrl, {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });
    try {
      await assertPublicHttpUrl(page.url());
    } catch (error) {
      await page.close().catch(() => undefined);
      return {
        url: targetUrl,
        ok: false,
        status: null,
        title: null,
        consoleErrors,
        pageErrors,
        errorTextFound: false,
        screenshotWebPath: null,
        steps,
        error: `Redirect target is not allowed: ${(error as Error).message}`,
      };
    }
    const status = response?.status() ?? null;
    const title = await page.title().catch(() => null);

    steps.push("Wait for the page to settle");
    await page.waitForTimeout(1500);

    const bodyText = (await page.locator("body").innerText().catch(() => "")) || "";
    const lower = bodyText.toLowerCase();
    const errorTextFound = ERROR_TEXT.some((t) => lower.includes(t));

    // Persist a screenshot artifact under /public so it's web-servable.
    steps.push("Capture screenshot");
    const screenshotWebPath = (await screenshot(page, requestId, "repro")) ?? null;

    const ok = status !== null && status < 400;
    return {
      url: targetUrl,
      ok,
      status,
      title,
      consoleErrors,
      pageErrors,
      errorTextFound,
      screenshotWebPath,
      steps,
    };
  } catch (err) {
    return {
      url: targetUrl,
      ok: false,
      status: null,
      title: null,
      consoleErrors,
      pageErrors,
      errorTextFound: false,
      screenshotWebPath: null,
      steps,
      error: (err as Error).message,
    };
  } finally {
    await browser?.close().catch(() => null);
  }
}

/** Pull the first http(s) URL out of free text, if any. */
export function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s)"'<>]+/i);
  return m ? m[0] : null;
}

// ---------------------------------------------------------------------------
// Shared sign-in helper (used by reproduceInBrowser and browserAgent)
// ---------------------------------------------------------------------------

function loginUrlFor(baseUrl: string, loginPath: string): string {
  const p = loginPath.trim() || "/login";
  if (/^https?:\/\//i.test(p)) return p;
  return `${baseUrl.replace(/\/+$/, "")}/${p.replace(/^\/+/, "")}`;
}

function isOnLoginPath(currentUrl: string, loginPath: string): boolean {
  // Query strings (e.g. ?next=/x&error=1) must not hide the fact that we are
  // still on the sign-in page, so compare origins + pathnames only.
  const raw = loginPath.split("?")[0] ?? "";
  try {
    const current = new URL(currentUrl);
    if (/^https?:\/\//i.test(raw)) {
      const wanted = new URL(raw);
      return (
        current.origin === wanted.origin &&
        current.pathname.replace(/\/+$/, "") === wanted.pathname.replace(/\/+$/, "")
      );
    }
    const wanted = `/${raw.replace(/^\/+/, "").replace(/\/+$/, "")}`;
    return (current.pathname.replace(/\/+$/, "") || "/") === wanted;
  } catch {
    return false;
  }
}

async function waitForSignedIn(
  page: Page,
  loginPath: string,
  timeoutMs: number,
  startedOnLoginPath: boolean
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const passwordFields = await page
      .locator('input[type="password"]:visible')
      .count()
      .catch(() => 1);
    // The password field disappearing is the strongest signal.
    if (passwordFields === 0) return true;
    // A URL change is only meaningful when we actually started at the login
    // path; apps that render the form elsewhere would otherwise look signed in.
    if (startedOnLoginPath && !isOnLoginPath(page.url(), loginPath)) return true;
    await page.waitForTimeout(500);
  }
  const remaining = await page
    .locator('input[type="password"]:visible')
    .count()
    .catch(() => 1);
  return (
    remaining === 0 || (startedOnLoginPath && !isOnLoginPath(page.url(), loginPath))
  );
}

/**
 * Sign in with the company's configured test account.
 *
 * Heuristics are intentionally forgiving (type, label, placeholder, autocomplete)
 * because companies wire up their own auth UI. Success is proven by the URL
 * leaving the login path OR the password field disappearing; anything else is
 * reported as a hard failure so a check never runs against a login screen.
 *
 * Secrets: the email/password are typed into the page but never added to
 * `steps`, logs, or error messages.
 */
export async function signIn(
  page: Page,
  baseUrl: string,
  auth: BrowserAuth | null | undefined
): Promise<SignInOutcome> {
  const steps: string[] = [];
  if (!hasBrowserAuth(auth)) return { attempted: false, ok: true, steps };

  const email = auth!.email!;
  const password = auth!.password!;
  const loginPath = (auth?.loginPath ?? "").trim() || "/login";
  const loginUrl = loginUrlFor(baseUrl, loginPath);

  try {
    steps.push(`Open the sign-in page at ${loginUrl}`);
    await page.goto(loginUrl, { waitUntil: "domcontentloaded", timeout: 20000 });

    const passwordField = page.locator('input[type="password"]:visible').first();
    const hasPasswordField = (await passwordField.count()) > 0;
    // Whether the URL itself is a reliable success signal: only if we actually
    // landed on the configured login path (some apps render the form at "/").
    const startedOnLoginPath = isOnLoginPath(page.url(), loginPath);

    if (!hasPasswordField) {
      // No form: either we were redirected away because the session is already
      // authenticated, or this isn't a password login page at all.
      if (!isOnLoginPath(page.url(), loginPath)) {
        steps.push("Already signed in — the app redirected away from the login page");
        return { attempted: true, ok: true, steps };
      }
      return {
        attempted: true,
        ok: false,
        steps,
        error:
          `No password field was found at ${loginUrl}. Set the company's app login path ` +
          `to the page that renders an email/password form (or leave it blank for /login).`,
      };
    }

    // Find the email/username field using the locators such forms share.
    let emailField = page
      .locator(
        'input[type="email"], input[name="email" i], input[autocomplete="username"], ' +
          'input[placeholder*="email" i], input[placeholder*="e-mail" i]'
      )
      .first();
    if ((await emailField.count()) === 0) {
      emailField = page.getByLabel(/e-?mail|user ?name/i).first();
    }
    if ((await emailField.count()) === 0) {
      return {
        attempted: true,
        ok: false,
        steps,
        error:
          "Could not find an email/username field on the login page. " +
          "Supported hints: input[type=email], name/placeholder containing 'email', " +
          "or a visible label containing 'Email'.",
      };
    }

    await emailField.fill(email);
    steps.push("Fill the email field with the configured test account");
    await passwordField.fill(password);
    steps.push("Fill the password field (value redacted)");
    steps.push("Submit the sign-in form");

    // Prefer the submit button of the password form so an OAuth/social button
    // ("Sign in with Google") is not clicked by mistake.
    const formSubmit = page
      .locator('form:has(input[type="password"]) button[type="submit"]')
      .first();
    if ((await formSubmit.count()) > 0) {
      await formSubmit.click({ timeout: 8000 });
    } else {
      const submit = page
        .getByRole("button", { name: /sign\s*in|log\s*in|login|continue|submit/i })
        .first();
      if ((await submit.count()) > 0) {
        await submit.click({ timeout: 8000 });
      } else {
        await passwordField.press("Enter");
      }
    }

    await page.waitForLoadState("domcontentloaded").catch(() => null);
    const signedIn = await waitForSignedIn(page, loginPath, 10000, startedOnLoginPath);
    if (!signedIn) {
      return {
        attempted: true,
        ok: false,
        steps,
        error:
          `Sign-in did not complete: the app still shows the login form at ${loginPath} ` +
          `after submitting the test credentials. Check the test account, the login path, ` +
          `and that the app accepts password sign-in.`,
      };
    }

    steps.push("Signed in successfully");
    return { attempted: true, ok: true, steps };
  } catch (err) {
    return {
      attempted: true,
      ok: false,
      steps,
      error: `Sign-in threw: ${(err as Error).message}`,
    };
  }
}
