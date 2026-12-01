"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { AGENT_ROLES, type AgentRole } from "@/lib/domain";
import {
  addCompanyRepo,
  normalizeRepoFullName,
  removeCompanyRepo,
  setCompanyDefaultRepo,
} from "@/lib/repos";
import { listUserRepos } from "@/lib/github";

/**
 * Company onboarding / runtime configuration.
 *
 * Everything here is company-scoped and guarded by `can.manageCompany`; the
 * pages also hide the controls for other roles, so a stray POST is the only
 * way to reach them and it is refused.
 */

export type CompanyFormState =
  | { ok?: string; error?: string; warning?: string }
  | undefined;

export interface RepoSuggestions {
  repos: string[];
  error?: string;
}

const PROVIDERS = ["deepseek"] as const;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** A preview template is valid when substituting the placeholders yields a URL. */
function isValidPreviewTemplate(template: string): boolean {
  const probe = template
    .replace(/\{branch\}/g, "baton-preview")
    .replace(/\{repo\}/g, "acme/webapp")
    .replace(/\{repoName\}/g, "webapp");
  return !/\s/.test(probe) && isHttpUrl(probe);
}

const runtimeSchema = z
  .object({
    appBaseUrl: z.string().trim().max(500, "Keep the app URL under 500 characters."),
    previewUrlTemplate: z
      .string()
      .trim()
      .max(500, "Keep the preview template under 500 characters."),
    appLoginPath: z.string().trim().max(200, "Keep the login path under 200 characters."),
    appTestEmail: z.string().trim().max(320, "Keep the test email under 320 characters."),
    appTestPassword: z.string().max(500, "Keep the test password under 500 characters."),
    requireBrowserVerification: z.boolean(),
    clearAppTestPassword: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.appBaseUrl && !isHttpUrl(value.appBaseUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["appBaseUrl"],
        message: "App base URL must be a full http(s) URL, e.g. https://app.acme.com.",
      });
    }
    if (value.previewUrlTemplate && !isValidPreviewTemplate(value.previewUrlTemplate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["previewUrlTemplate"],
        message:
          "Preview template must be a full URL using {branch}, {repo} or {repoName}, " +
          "e.g. https://app-{branch}.up.railway.app.",
      });
    }
    if (value.appLoginPath) {
      if (!value.appLoginPath.startsWith("/")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["appLoginPath"],
          message: "Login path must start with / (e.g. /login).",
        });
      } else if (/\s/.test(value.appLoginPath)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["appLoginPath"],
          message: "Login path can't contain spaces.",
        });
      }
    }
    if (value.appTestEmail && !z.string().email().safeParse(value.appTestEmail).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["appTestEmail"],
        message: "Test email doesn't look like an email address.",
      });
    }
  });

/** Normalize `provider:model` (case-insensitive provider); null if unusable. */
function normalizeRoute(raw: string): string | null {
  const match = /^([A-Za-z]+)\s*:\s*(\S+)$/.exec(raw);
  if (!match) return null;
  const provider = match[1].toLowerCase();
  if (!(PROVIDERS as readonly string[]).includes(provider)) return null;
  return `${provider}:${match[2]}`;
}

/**
 * Save the app/browser/QA runtime settings and the per-agent model routing.
 *
 * The test password is write-only: a blank field keeps whatever cipher is
 * already stored; the plaintext is encrypted with AUTH_SECRET and never read
 * back into the UI.
 */
export async function saveCompanyRuntimeSettings(
  _prev: CompanyFormState,
  formData: FormData
): Promise<CompanyFormState> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    return { error: "Only owners and admins can change company settings." };
  }

  const parsed = runtimeSchema.safeParse({
    appBaseUrl: String(formData.get("appBaseUrl") ?? ""),
    previewUrlTemplate: String(formData.get("previewUrlTemplate") ?? ""),
    appLoginPath: String(formData.get("appLoginPath") ?? ""),
    appTestEmail: String(formData.get("appTestEmail") ?? ""),
    appTestPassword: String(formData.get("appTestPassword") ?? ""),
    requireBrowserVerification: formData.get("requireBrowserVerification") === "on",
    clearAppTestPassword: formData.get("clearAppTestPassword") === "on",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the values and try again." };
  }
  const values = parsed.data;

  // Keep only valid provider:model entries; report the rest instead of failing
  // the whole save (a blank field means "use the deployment default").
  const routing: Partial<Record<AgentRole, string>> = {};
  const invalid: string[] = [];
  for (const role of AGENT_ROLES) {
    const raw = String(formData.get(`routing_${role}`) ?? "").trim();
    if (!raw) continue;
    const route = normalizeRoute(raw);
    if (route) routing[role] = route;
    else invalid.push(role);
  }

  const passwordUpdate =
    values.appTestPassword.trim().length > 0
      ? encryptSecret(values.appTestPassword)
      : values.clearAppTestPassword
        ? null
        : undefined;

  await db.company.update({
    where: { id: user.companyId },
    data: {
      appBaseUrl: values.appBaseUrl || null,
      previewUrlTemplate: values.previewUrlTemplate || null,
      appLoginPath: values.appLoginPath || null,
      appTestEmail: values.appTestEmail || null,
      requireBrowserVerification: values.requireBrowserVerification,
      modelRouting: JSON.stringify(routing),
      ...(passwordUpdate !== undefined
        ? { appTestPasswordCipher: passwordUpdate }
        : {}),
    },
  });

  revalidatePath("/settings");
  revalidatePath("/integrations");
  revalidatePath("/requests/new");

  if (invalid.length > 0) {
    return {
      ok: "Settings saved.",
      warning:
        `Ignored routing for ${invalid.join(", ")} — use provider:model with provider ` +
        `${PROVIDERS.join(", ")}.`,
    };
  }
  return { ok: "Settings saved." };
}

/**
 * Unlink GitHub. The OAuth identity and token are cleared, along with the
 * default-repo mirror on Company. Attached repos are kept (they're not
 * secrets) but their default flag is dropped so nothing points at a target we
 * can no longer reach; reconnecting + adding a repo picks a default again.
 */
export async function disconnectGithub(): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) return;

  await db.company.update({
    where: { id: user.companyId },
    data: {
      githubConnected: false,
      githubLogin: null,
      githubAvatarUrl: null,
      githubAccessToken: null,
      githubDefaultRepo: null,
    },
  });
  await db.repo.updateMany({
    where: { companyId: user.companyId },
    data: { isDefault: false },
  });

  revalidatePath("/settings");
  revalidatePath("/integrations");
  revalidatePath("/requests");
}

/** Attach an `owner/name` repository; the first one becomes the default. */
export async function addRepo(
  _prev: CompanyFormState,
  formData: FormData
): Promise<CompanyFormState> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    return { error: "Only owners and admins can manage repositories." };
  }

  const raw = String(formData.get("repoFullName") ?? "");
  const fullName = normalizeRepoFullName(raw);
  if (!fullName) {
    return { error: "Enter a repository as owner/name, e.g. acme/webapp." };
  }

  const existing = await db.repo.findUnique({
    where: { companyId_fullName: { companyId: user.companyId, fullName } },
  });
  if (!existing) await addCompanyRepo(user.companyId, fullName);

  // addCompanyRepo only promotes the very first repo. After a disconnect (or
  // when repos outlive a cleared default) there may be rows but no default, so
  // promote the repo the user just added.
  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: { githubDefaultRepo: true },
  });
  if (!company?.githubDefaultRepo) {
    const repo =
      existing ??
      (await db.repo.findUnique({
        where: { companyId_fullName: { companyId: user.companyId, fullName } },
      }));
    if (repo) await setCompanyDefaultRepo(user.companyId, repo.id);
  }

  revalidatePath("/settings");
  revalidatePath("/integrations");
  revalidatePath("/requests");
  revalidatePath("/requests/new");
  return {
    ok: existing
      ? `${fullName} is already connected.`
      : `Added ${fullName}.`,
  };
}

export async function setDefaultRepo(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) return;

  const repoId = String(formData.get("repoId") ?? "");
  if (!repoId) return;

  await setCompanyDefaultRepo(user.companyId, repoId);
  revalidatePath("/settings");
  revalidatePath("/integrations");
  revalidatePath("/requests");
  revalidatePath("/requests/new");
}

/** Remove a repo; the UI confirms first, then calls this with the repo id. */
export async function removeRepo(repoId: string): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) return;
  if (!repoId) return;

  await removeCompanyRepo(user.companyId, repoId);
  revalidatePath("/settings");
  revalidatePath("/integrations");
  revalidatePath("/requests");
  revalidatePath("/requests/new");
}

/**
 * Fetch the connected account's repos for the add-repo datalist. The OAuth
 * token is decrypted server-side only; the browser receives names, never the
 * token. Called on demand so a slow/unavailable GitHub can't stall the
 * settings page render.
 */
export async function loadGithubRepoSuggestions(): Promise<RepoSuggestions> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    return { repos: [], error: "Only owners and admins can browse repositories." };
  }

  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: { githubAccessToken: true },
  });
  const token = decryptSecret(company?.githubAccessToken);
  if (!token) {
    return { repos: [], error: "Connect GitHub first to load your repositories." };
  }

  try {
    const repos = await listUserRepos(token);
    return {
      repos: repos.map((repo) => repo.fullName).sort((a, b) => a.localeCompare(b)),
    };
  } catch (err) {
    return {
      repos: [],
      error: `GitHub didn't return repositories: ${(err as Error).message}`,
    };
  }
}
