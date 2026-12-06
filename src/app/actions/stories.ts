"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { can } from "@/lib/auth";
import { logEvent } from "@/lib/agents/orchestrator";
import { aiReady, pickModel, runAgentJson } from "@/lib/ai/providers";
import { withAiUsage } from "@/lib/ai/usage";
import { features } from "@/lib/env";
import {
  linesToArray,
  parseStorySnapshot,
  storySnapshot,
  storyUpdateFromFields,
  type StoryFields,
} from "@/lib/story-edit";

/** Editable story fields, used for both the snapshot and the update. */
function fieldsFromRow(row: {
  epic: string;
  title: string;
  asA: string;
  iWant: string;
  soThat: string;
  acceptance: string;
  size: string;
  points: number | null;
  confidence: string;
  frontend: string;
  backend: string;
  ux: string;
  testing: string;
  qaRules: string;
  playwright: string;
  files: string;
}): StoryFields {
  return {
    epic: row.epic,
    title: row.title,
    asA: row.asA,
    iWant: row.iWant,
    soThat: row.soThat,
    acceptance: row.acceptance,
    size: row.size,
    points: row.points,
    confidence: row.confidence,
    frontend: row.frontend,
    backend: row.backend,
    ux: row.ux,
    testing: row.testing,
    qaRules: row.qaRules,
    playwright: row.playwright,
    files: row.files,
  };
}

/** Edit a story in place; the previous wording is kept as a version. */
export async function updateStory(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const storyId = String(formData.get("storyId") ?? "");
  const story = await db.story.findFirst({
    where: { id: storyId, request: { companyId: user.companyId } },
    select: {
      id: true,
      requestId: true,
      version: true,
      epic: true,
      title: true,
      asA: true,
      iWant: true,
      soThat: true,
      acceptance: true,
      size: true,
      points: true,
      confidence: true,
      frontend: true,
      backend: true,
      ux: true,
      testing: true,
      qaRules: true,
      playwright: true,
      files: true,
    },
  });
  if (!story) redirect("/requests");

  const title = String(formData.get("title") ?? "").trim();
  if (!title) redirect(`/requests/${story.requestId}?story=title`);

  const next: StoryFields = {
    epic: String(formData.get("epic") ?? ""),
    title,
    asA: String(formData.get("asA") ?? ""),
    iWant: String(formData.get("iWant") ?? ""),
    soThat: String(formData.get("soThat") ?? ""),
    acceptance: JSON.stringify(linesToArray(String(formData.get("acceptance") ?? ""), 20)),
    size: String(formData.get("size") ?? story.size),
    points: Number(formData.get("points") ?? story.points ?? 3),
    confidence: String(formData.get("confidence") ?? story.confidence),
    frontend: String(formData.get("frontend") ?? ""),
    backend: String(formData.get("backend") ?? ""),
    ux: String(formData.get("ux") ?? ""),
    testing: String(formData.get("testing") ?? ""),
    qaRules: story.qaRules,
    playwright: String(formData.get("playwright") ?? story.playwright),
    files: JSON.stringify(linesToArray(String(formData.get("files") ?? ""), 20)),
  };

  await db.storyVersion.create({
    data: {
      storyId: story.id,
      version: story.version,
      snapshot: storySnapshot(fieldsFromRow(story)),
      createdById: user.id,
    },
  });

  await db.story.update({
    where: { id: story.id },
    data: {
      ...storyUpdateFromFields(next),
      version: { increment: 1 },
      editedById: user.id,
      editedAt: new Date(),
      model: "manual",
    },
  });

  await logEvent(
    story.requestId,
    "story",
    `${user.name ?? user.email} edited ${story.title} to v${story.version + 1}.`,
    { storyId: story.id, version: story.version + 1 }
  );

  revalidatePath(`/requests/${story.requestId}`);
  redirect(`/requests/${story.requestId}?story=saved`);
}

export async function restoreStoryVersion(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const versionId = String(formData.get("versionId") ?? "");
  const version = await db.storyVersion.findFirst({
    where: { id: versionId, story: { request: { companyId: user.companyId } } },
    include: {
      story: {
        select: {
          id: true,
          requestId: true,
          version: true,
          epic: true,
          title: true,
          asA: true,
          iWant: true,
          soThat: true,
          acceptance: true,
          size: true,
          points: true,
          confidence: true,
          frontend: true,
          backend: true,
          ux: true,
          testing: true,
          qaRules: true,
          playwright: true,
          files: true,
        },
      },
    },
  });
  if (!version) redirect("/requests");

  const restored = parseStorySnapshot(version.snapshot);
  if (!restored) redirect(`/requests/${version.story.requestId}?story=invalid`);

  await db.storyVersion.create({
    data: {
      storyId: version.story.id,
      version: version.story.version,
      snapshot: storySnapshot(fieldsFromRow(version.story)),
      createdById: user.id,
    },
  });

  await db.story.update({
    where: { id: version.story.id },
    data: {
      ...storyUpdateFromFields(restored),
      version: { increment: 1 },
      editedById: user.id,
      editedAt: new Date(),
      model: "manual",
    },
  });

  await logEvent(
    version.story.requestId,
    "story",
    `${user.name ?? user.email} restored story v${version.version} as v${version.story.version + 1}.`,
    { storyId: version.story.id, restoredVersion: version.version }
  );

  revalidatePath(`/requests/${version.story.requestId}`);
  redirect(`/requests/${version.story.requestId}?story=restored`);
}

/** Ask the model to update the story from its current wording, then keep it. */
export async function promptEditStory(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.runPipeline(user.role)) redirect("/requests");

  const storyId = String(formData.get("storyId") ?? "");
  const instruction = String(formData.get("instruction") ?? "").trim();
  if (!instruction) redirect("/requests");

  const story = await db.story.findFirst({
    where: { id: storyId, request: { companyId: user.companyId } },
  });
  if (!story) redirect("/requests");

  if (!features.ai || !aiReady()) {
    redirect(`/requests/${story.requestId}?story=no-ai`);
  }

  const model = pickModel("product", null).model;
  let updated: Record<string, unknown> | null = null;
  try {
    const json = await withAiUsage(
      {
        companyId: user.companyId,
        requestId: story.requestId,
        actorId: user.id,
        kind: "story-edit",
        role: "product",
      },
      () =>
        runAgentJson<Record<string, unknown>>({
          role: "product",
          routing: null,
          req: {
            system:
              "You edit a development-ready user story for a business analyst. Return JSON only: { \"story\": { title, epic, asA, iWant, soThat, acceptance: string[], size: XS|S|M|L|XL, points, confidence: low|medium|high, frontend, backend, ux, testing, playwright, files: string[] } }. Keep untouched fields as they are. Do not write implementation code.",
            user: [
              `Current story: ${JSON.stringify({
                title: story.title,
                epic: story.epic,
                asA: story.asA,
                iWant: story.iWant,
                soThat: story.soThat,
                acceptance: JSON.parse(story.acceptance || "[]"),
                size: story.size,
                points: story.points,
                confidence: story.confidence,
                frontend: story.frontend,
                backend: story.backend,
                ux: story.ux,
                testing: story.testing,
                playwright: story.playwright,
                files: JSON.parse(story.files || "[]"),
              })}`,
              "",
              `Change requested: ${instruction}`,
              "",
              "Return the updated story.",
            ].join("\n"),
            maxTokens: 2200,
          },
        })
    );
    updated = (json.story ?? null) as Record<string, unknown> | null;
  } catch (err) {
    await logEvent(
      story.requestId,
      "story",
      `AI story edit failed: ${(err as Error).message}`,
      undefined,
      "warn"
    );
  }

  if (!updated) redirect(`/requests/${story.requestId}?story=invalid`);

  const asArray = (value: unknown, fallback: string) => {
    if (Array.isArray(value)) {
      return JSON.stringify(value.map((item) => String(item)).filter(Boolean));
    }
    return fallback;
  };

  const next: StoryFields = {
    epic: String(updated.epic ?? story.epic),
    title: String(updated.title ?? story.title).trim() || story.title,
    asA: String(updated.asA ?? story.asA),
    iWant: String(updated.iWant ?? story.iWant),
    soThat: String(updated.soThat ?? story.soThat),
    acceptance: asArray(updated.acceptance, story.acceptance),
    size: String(updated.size ?? story.size),
    points: Number(updated.points ?? story.points ?? 3),
    confidence: String(updated.confidence ?? story.confidence),
    frontend: String(updated.frontend ?? story.frontend),
    backend: String(updated.backend ?? story.backend),
    ux: String(updated.ux ?? story.ux),
    testing: String(updated.testing ?? story.testing),
    qaRules: story.qaRules,
    playwright: String(updated.playwright ?? story.playwright),
    files: asArray(updated.files, story.files),
  };

  await db.storyVersion.create({
    data: {
      storyId: story.id,
      version: story.version,
      snapshot: storySnapshot(fieldsFromRow(story)),
      createdById: user.id,
    },
  });

  await db.story.update({
    where: { id: story.id },
    data: {
      ...storyUpdateFromFields(next),
      version: { increment: 1 },
      editedById: user.id,
      editedAt: new Date(),
      model: `ai-edit · ${model}`,
    },
  });

  await logEvent(
    story.requestId,
    "story",
    `${user.name ?? user.email} asked for a story change: "${instruction.slice(0, 120)}" (v${story.version + 1}).`,
    { storyId: story.id, version: story.version + 1 }
  );

  revalidatePath(`/requests/${story.requestId}`);
  redirect(`/requests/${story.requestId}?story=ai`);
}