"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { enqueueCompanyJob } from "@/lib/queue";
import { normalizeRepoFullName } from "@/lib/repos";

/**
 * Projects tie one Jira project + one GitHub repo + the knowledge-model baseline
 * MyLittleBA builds for them. Mutations are company-admin work; running the baseline
 * jobs is delivery work, so it follows the pipeline role gate.
 */

export type ProjectFormState = { error?: string; saved?: boolean } | undefined;
export type CompanyJobState = { error?: string; ok?: string } | undefined;

const projectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Give the project a name")
    .max(120, "Keep the project name under 120 characters"),
  repoFullName: z.string().trim().max(200).optional(),
  jiraProjectKey: z.string().trim().max(20).optional(),
  figmaFileKey: z.string().trim().max(200).optional(),
  figmaPrototypeUrl: z.string().trim().max(500).optional(),
});

function normalizeFigmaKey(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const match = value.match(/\/(?:file|design)\/([A-Za-z0-9]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9]+$/.test(value) ? value : null;
}

/** URL-safe slug base; uniqueness per company is enforced by uniqueSlug(). */
function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "project";
}

async function uniqueSlug(
  companyId: string,
  base: string,
  excludeId?: string
): Promise<string> {
  let slug = base;
  for (let i = 2; i < 100; i++) {
    const existing = await db.project.findUnique({
      where: { companyId_slug: { companyId, slug } },
      select: { id: true },
    });
    if (!existing || existing.id === excludeId) return slug;
    slug = `${base.slice(0, 44)}-${i}`;
  }
  return `${base.slice(0, 36)}-${Date.now().toString(36)}`;
}

/** Normalize optional form fields into project columns. Error text when invalid. */
function readProjectFields(formData: FormData):
  | {
      ok: true;
      name: string;
      repoFullName: string | null;
      jiraProjectKey: string | null;
      figmaFileKey: string | null;
      figmaPrototypeUrl: string | null;
    }
  | { ok: false; error: string } {
  const parsed = projectSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    repoFullName: String(formData.get("repoFullName") ?? ""),
    jiraProjectKey: String(formData.get("jiraProjectKey") ?? ""),
    figmaFileKey: String(formData.get("figmaFileKey") ?? ""),
    figmaPrototypeUrl: String(formData.get("figmaPrototypeUrl") ?? ""),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid project." };
  }

  const rawRepo = (parsed.data.repoFullName ?? "").trim();
  let repoFullName: string | null = null;
  if (rawRepo) {
    repoFullName = normalizeRepoFullName(rawRepo);
    if (!repoFullName) {
      return { ok: false, error: "Repository must look like owner/name (e.g. acme/storefront)." };
    }
  }

  const rawKey = (parsed.data.jiraProjectKey ?? "").toUpperCase();
  let jiraProjectKey: string | null = null;
  if (rawKey) {
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(rawKey)) {
      return { ok: false, error: "Jira project key must look like ENG or ACME (2–10 characters)." };
    }
    jiraProjectKey = rawKey;
  }

  const rawFigma = (parsed.data.figmaFileKey ?? "").trim();
  let figmaFileKey: string | null = null;
  if (rawFigma) {
    figmaFileKey = normalizeFigmaKey(rawFigma);
    if (!figmaFileKey) {
      return { ok: false, error: "Figma must be a file URL or a Figma file key." };
    }
  }
  const figmaPrototypeUrl = (parsed.data.figmaPrototypeUrl ?? "").trim() || null;

  return {
    ok: true,
    name: parsed.data.name,
    repoFullName,
    jiraProjectKey,
    figmaFileKey,
    figmaPrototypeUrl,
  };
}

export async function createProject(
  _prev: ProjectFormState,
  formData: FormData
): Promise<ProjectFormState> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    return { error: "Only owners and admins can add projects." };
  }

  const fields = readProjectFields(formData);
  if (!fields.ok) return { error: fields.error };

  const slug = await uniqueSlug(user.companyId, slugify(fields.name));
  await db.project.create({
    data: {
      companyId: user.companyId,
      name: fields.name,
      slug,
      repoFullName: fields.repoFullName,
      jiraProjectKey: fields.jiraProjectKey,
      figmaFileKey: fields.figmaFileKey,
      figmaPrototypeUrl: fields.figmaPrototypeUrl,
    },
  });

  revalidatePath("/projects");
  revalidatePath("/requests/new");
  return { saved: true };
}

export async function updateProject(
  _prev: ProjectFormState,
  formData: FormData
): Promise<ProjectFormState> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    return { error: "Only owners and admins can edit projects." };
  }

  const projectId = String(formData.get("projectId") ?? "").trim();
  if (!projectId) return { error: "Missing project." };

  const project = await db.project.findFirst({
    where: { id: projectId, companyId: user.companyId },
    select: { id: true },
  });
  if (!project) return { error: "That project does not belong to this workspace." };

  const fields = readProjectFields(formData);
  if (!fields.ok) return { error: fields.error };

  await db.project.update({
    where: { id: project.id },
    data: {
      name: fields.name,
      repoFullName: fields.repoFullName,
      jiraProjectKey: fields.jiraProjectKey,
      figmaFileKey: fields.figmaFileKey,
      figmaPrototypeUrl: fields.figmaPrototypeUrl,
    },
  });

  revalidatePath("/projects");
  revalidatePath("/requests/new");
  return { saved: true };
}

export async function deleteProject(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) return;

  const projectId = String(formData.get("projectId") ?? "").trim();
  if (!projectId) return;

  await db.project.deleteMany({
    where: { id: projectId, companyId: user.companyId },
  });
  revalidatePath("/projects");
  revalidatePath("/requests/new");
}

const COMPANY_JOB_LABELS: Record<string, string> = {
  seed_requirements: "requirements corpus seed",
  extract_design: "design-system extraction",
};

/**
 * Queue one of the existing company-scoped baseline jobs. The worker runs it
 * against the company's default repo (see runSeedJob/runDesignJob in queue.ts).
 */
export async function enqueueCompanyJobAction(
  _prev: CompanyJobState,
  formData: FormData
): Promise<CompanyJobState> {
  const user = await requireUser();
  if (!can.manageCompany(user.role) && !can.runPipeline(user.role)) {
    return { error: "Your role can't start company jobs." };
  }

  const kind = String(formData.get("kind") ?? "");
  const label = COMPANY_JOB_LABELS[kind];
  if (kind !== "seed_requirements" && kind !== "extract_design") {
    return { error: "Unknown job." };
  }

  const company = await db.company.findUnique({
    where: { id: user.companyId },
    select: { githubConnected: true, githubDefaultRepo: true },
  });
  if (!company || !company.githubConnected || !company.githubDefaultRepo) {
    return {
      error:
        "Connect GitHub and set a default repository in Settings before running this job.",
    };
  }

  try {
    await enqueueCompanyJob(kind, user.companyId);
  } catch (err) {
    return {
      error: `Could not queue the ${label}: ${(err as Error).message || "unknown error"}`,
    };
  }

  revalidatePath("/projects");
  revalidatePath("/requirements");
  return { ok: `Queued the ${label}. It will run against ${company.githubDefaultRepo}.` };
}
