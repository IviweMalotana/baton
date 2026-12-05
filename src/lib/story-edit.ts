/**
 * Pure helpers for editing a story and keeping a version snapshot.
 * Kept separate from the server action so they can be tested offline.
 */

export type StorySize = "XS" | "S" | "M" | "L" | "XL";
export type StoryConfidence = "low" | "medium" | "high";

export interface StoryFields {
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
}

export function linesToArray(value: string | null | undefined, max = 20): string[] {
  return (value ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*]\s*/, ""))
    .filter(Boolean)
    .slice(0, max);
}

export function normalizeSize(raw: unknown): StorySize {
  const value = String(raw ?? "").trim().toUpperCase();
  return (["XS", "S", "M", "L", "XL"] as StorySize[]).find((size) => size === value) ?? "M";
}

export function normalizeConfidence(raw: unknown): StoryConfidence {
  const value = String(raw ?? "").trim().toLowerCase();
  return value === "low" || value === "high" ? value : "medium";
}

export function normalizePoints(raw: unknown): number | null {
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return Math.max(1, Math.min(21, Math.round(value)));
}

/** Serialise the editable fields for a version row. */
export function storySnapshot(fields: StoryFields): string {
  return JSON.stringify({
    epic: fields.epic,
    title: fields.title,
    asA: fields.asA,
    iWant: fields.iWant,
    soThat: fields.soThat,
    acceptance: fields.acceptance,
    size: normalizeSize(fields.size),
    points: normalizePoints(fields.points),
    confidence: normalizeConfidence(fields.confidence),
    frontend: fields.frontend,
    backend: fields.backend,
    ux: fields.ux,
    testing: fields.testing,
    qaRules: fields.qaRules,
    playwright: fields.playwright,
    files: fields.files,
  });
}

/** Parse a stored snapshot back into safe update fields. */
export function parseStorySnapshot(raw: string): StoryFields | null {
  try {
    const value = JSON.parse(raw) as Partial<StoryFields>;
    if (!value || typeof value.title !== "string" || !value.title.trim()) return null;
    return {
      epic: String(value.epic ?? ""),
      title: String(value.title),
      asA: String(value.asA ?? ""),
      iWant: String(value.iWant ?? ""),
      soThat: String(value.soThat ?? ""),
      acceptance: String(value.acceptance ?? "[]"),
      size: normalizeSize(value.size),
      points: normalizePoints(value.points),
      confidence: normalizeConfidence(value.confidence),
      frontend: String(value.frontend ?? ""),
      backend: String(value.backend ?? ""),
      ux: String(value.ux ?? ""),
      testing: String(value.testing ?? ""),
      qaRules: String(value.qaRules ?? "[]"),
      playwright: String(value.playwright ?? ""),
      files: String(value.files ?? "[]"),
    };
  } catch {
    return null;
  }
}

/** Build the Prisma update payload from parsed fields. */
export function storyUpdateFromFields(fields: StoryFields): {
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
} {
  return {
    epic: fields.epic.slice(0, 200),
    title: fields.title.slice(0, 200),
    asA: fields.asA.slice(0, 200),
    iWant: fields.iWant.slice(0, 600),
    soThat: fields.soThat.slice(0, 600),
    acceptance: fields.acceptance,
    size: normalizeSize(fields.size),
    points: normalizePoints(fields.points),
    confidence: normalizeConfidence(fields.confidence),
    frontend: fields.frontend.slice(0, 1200),
    backend: fields.backend.slice(0, 1200),
    ux: fields.ux.slice(0, 1200),
    testing: fields.testing.slice(0, 1200),
    qaRules: fields.qaRules,
    playwright: fields.playwright.slice(0, 6000),
    files: fields.files,
  };
}
