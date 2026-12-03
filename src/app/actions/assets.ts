"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/guards";
import { isHttpUrl } from "@/lib/company-config";

/**
 * Strict company asset library.
 *
 * These are the prototypes, screenshots, components, design rules, copy rules
 * and brand documents the UX/copy/release agents read before they draft. Every
 * row is company-scoped: reads and writes always carry `companyId`, and only
 * owners/admins can add or remove.
 *
 * Text files are read in the action itself (the Next server-action body limit
 * is 2 MB, comfortably above the 200 KB cap below), so there is no extra
 * upload route and no file contents are ever served back publicly.
 */

export type AssetState = { error?: string; saved?: boolean } | undefined;

const ASSET_KINDS = [
  "prototype",
  "screenshot",
  "component",
  "design-rule",
  "copy-rule",
  "brand",
  "document",
  "other",
] as const;

type AssetKind = (typeof ASSET_KINDS)[number];

const KIND_SET = new Set<string>(ASSET_KINDS);

const MAX_FILE_BYTES = 200 * 1024;
const MAX_CONTENT_CHARS = 30000;
const MAX_TITLE_CHARS = 160;
const MAX_DESCRIPTION_CHARS = 2000;
const MAX_URL_CHARS = 1000;

const TEXT_EXT = /\.(txt|md|markdown|csv|json|html?|css|ya?ml)$/i;
const TEXT_MIME = /^(text\/|application\/(json|ya?ml)\b)/i;

/** Mirror of the knowledge upload: HTML is reduced to its readable text. */
function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s{2,}/g, " ")
    .trim();
}

type FileRead =
  | { content: string; filename: string; contentType: string; bytes: number }
  | { error: string };

async function readTextAsset(file: File): Promise<FileRead> {
  const name = file.name || "file";
  const contentType = file.type || "application/octet-stream";

  if (file.size > MAX_FILE_BYTES) {
    return {
      error: `${name} is ${Math.ceil(file.size / 1024)} KB. Text files are limited to 200 KB — trim it, paste the relevant part, or upload the file somewhere and use its URL.`,
    };
  }

  const isTextByName = TEXT_EXT.test(name);
  const isTextByType = TEXT_MIME.test(contentType);
  if (!isTextByName && !isTextByType) {
    return {
      error: `${name} isn't a text file. Upload the hosted URL instead (Figma, Drive, a screenshot link), or use TXT, MD, CSV, JSON, HTML, CSS or YAML.`,
    };
  }

  const raw = Buffer.from(await file.arrayBuffer()).toString("utf8");
  const isHtml = /\.html?$/i.test(name) || /^text\/html/i.test(contentType);
  const text = isHtml ? stripHtml(raw) : raw;
  const content = text.replace(/\r\n/g, "\n").trim();

  if (!content) {
    return { error: `I couldn't read any text from ${name}.` };
  }

  return {
    content,
    filename: name.slice(0, 200),
    contentType: contentType.slice(0, 120),
    bytes: file.size,
  };
}

/**
 * Add one asset. Also exposed as `addCompanyAssetState` so the client form can
 * use `useFormState` and show validation errors in place.
 */
export async function addCompanyAsset(formData: FormData): Promise<AssetState> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) {
    return { error: "Only owners and admins can edit company assets." };
  }

  const kind = String(formData.get("kind") ?? "").trim();
  if (!KIND_SET.has(kind)) {
    return { error: "Choose a valid asset kind." };
  }

  const title = String(formData.get("title") ?? "").trim().slice(0, MAX_TITLE_CHARS);
  if (!title) {
    return { error: "Give the asset a short title." };
  }

  const description = String(formData.get("description") ?? "")
    .trim()
    .slice(0, MAX_DESCRIPTION_CHARS);

  const rawUrl = String(formData.get("url") ?? "").trim().slice(0, MAX_URL_CHARS);
  if (rawUrl && !isHttpUrl(rawUrl)) {
    return { error: "The URL needs to start with http:// or https://." };
  }

  let content = String(formData.get("content") ?? "").trim();
  const metadata: Record<string, unknown> = {
    source: "manual",
    sourceFilename: null,
    contentType: null,
  };

  const file = formData.get("file");
  if (file instanceof File && file.size > 0) {
    const read = await readTextAsset(file);
    if ("error" in read) return { error: read.error };

    // Pasted guidance stays first; the file is appended as supporting detail.
    content = content ? `${content}\n\n${read.content}` : read.content;
    metadata.source = "file";
    metadata.sourceFilename = read.filename;
    metadata.contentType = read.contentType;
    metadata.bytes = read.bytes;
  }

  if (!rawUrl && !content) {
    return { error: "Add a hosted URL, paste the content, or upload a text file." };
  }

  content = content.slice(0, MAX_CONTENT_CHARS);
  metadata.contentChars = content.length;

  await db.companyAsset.create({
    data: {
      companyId: user.companyId,
      createdById: user.id,
      kind: kind as AssetKind,
      title,
      description,
      content,
      url: rawUrl || null,
      metadata: JSON.stringify(metadata),
      status: "active",
    },
  });

  revalidatePath("/knowledge");
  revalidatePath("/settings");
  return { saved: true };
}

/** `useFormState` adapter — same behaviour, state-shaped signature. */
export async function addCompanyAssetState(
  _prev: AssetState,
  formData: FormData
): Promise<AssetState> {
  return addCompanyAsset(formData);
}

/** Company-scoped removal; a stray POST from another company deletes nothing. */
export async function deleteCompanyAsset(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (!can.manageCompany(user.role)) return;

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  await db.companyAsset.deleteMany({ where: { id, companyId: user.companyId } });

  revalidatePath("/knowledge");
  revalidatePath("/settings");
}
