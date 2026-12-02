/**
 * Structured company writing style.
 *
 * Kept pure so the prompt block and validation can be tested without the
 * database. The BRD, discovery, planner and release agents all receive the
 * resolved block.
 */

export type WritingTone = "plain" | "formal" | "warm" | "direct" | "technical";
export type WritingPerson = "third" | "first" | "second";
export type WritingLength = "concise" | "standard" | "detailed";
export type ReadingLevel = "plain" | "business" | "expert";

export interface WritingStyle {
  tone: WritingTone;
  person: WritingPerson;
  length: WritingLength;
  readingLevel: ReadingLevel;
  bannedPhrases: string[];
  preferredTerms: string[];
  sample: string;
}

export interface ResolvedWritingStyle {
  style: WritingStyle;
  label: string;
  promptBlock: string;
}

export const WRITING_TONES: WritingTone[] = ["plain", "formal", "warm", "direct", "technical"];
export const WRITING_PERSONS: WritingPerson[] = ["third", "first", "second"];
export const WRITING_LENGTHS: WritingLength[] = ["concise", "standard", "detailed"];
export const READING_LEVELS: ReadingLevel[] = ["plain", "business", "expert"];

export const DEFAULT_WRITING_STYLE: WritingStyle = {
  tone: "plain",
  person: "third",
  length: "concise",
  readingLevel: "business",
  bannedPhrases: [],
  preferredTerms: [],
  sample: "",
};

function safeParse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 40)
    : [];
}

export function parseWritingStyle(input: unknown): WritingStyle {
  const raw = safeParse(input);
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    tone: pick(record.tone, WRITING_TONES, DEFAULT_WRITING_STYLE.tone),
    person: pick(record.person, WRITING_PERSONS, DEFAULT_WRITING_STYLE.person),
    length: pick(record.length, WRITING_LENGTHS, DEFAULT_WRITING_STYLE.length),
    readingLevel: pick(record.readingLevel, READING_LEVELS, DEFAULT_WRITING_STYLE.readingLevel),
    bannedPhrases: stringList(record.bannedPhrases),
    preferredTerms: stringList(record.preferredTerms),
    sample: typeof record.sample === "string" ? record.sample.trim().slice(0, 2000) : "",
  };
}

export function isValidWritingStyle(input: unknown): boolean {
  const raw = safeParse(input);
  if (!raw || typeof raw !== "object") return false;
  const record = raw as Record<string, unknown>;
  return (
    WRITING_TONES.includes(record.tone as WritingTone) &&
    WRITING_PERSONS.includes(record.person as WritingPerson) &&
    WRITING_LENGTHS.includes(record.length as WritingLength) &&
    READING_LEVELS.includes(record.readingLevel as ReadingLevel) &&
    Array.isArray(record.bannedPhrases) &&
    Array.isArray(record.preferredTerms) &&
    typeof record.sample === "string"
  );
}

const TONE_LABEL: Record<WritingTone, string> = {
  plain: "Plain language",
  formal: "Formal",
  warm: "Warm",
  direct: "Direct",
  technical: "Technical",
};

const PERSON_LABEL: Record<WritingPerson, string> = {
  third: "third person",
  first: "first person",
  second: "second person",
};

const LENGTH_LABEL: Record<WritingLength, string> = {
  concise: "concise",
  standard: "standard",
  detailed: "detailed",
};

const READING_LABEL: Record<ReadingLevel, string> = {
  plain: "plain-English",
  business: "business",
  expert: "expert",
};

export function resolveWritingStyle(input: unknown): ResolvedWritingStyle {
  const style = parseWritingStyle(input);
  const label = `${TONE_LABEL[style.tone]} · ${LENGTH_LABEL[style.length]} · ${PERSON_LABEL[style.person]}`;
  const lines = [
    "Company writing style:",
    `- Tone: ${TONE_LABEL[style.tone]}.`,
    `- Person: ${PERSON_LABEL[style.person]}.`,
    `- Length: ${LENGTH_LABEL[style.length]}.`,
    `- Reading level: ${READING_LABEL[style.readingLevel]}.`,
  ];
  if (style.bannedPhrases.length) {
    lines.push(`- Never use these phrases: ${style.bannedPhrases.join("; ")}.`);
  }
  if (style.preferredTerms.length) {
    lines.push(`- Prefer these terms: ${style.preferredTerms.join("; ")}.`);
  }
  if (style.sample) {
    lines.push(`- Match this sample voice:\n"""\n${style.sample}\n"""`);
  }
  return { style, label, promptBlock: lines.join("\n") };
}
