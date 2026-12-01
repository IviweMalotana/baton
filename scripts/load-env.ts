import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Load `.env` for standalone scripts (`tsx scripts/worker.ts`,
 * `tsx prisma/seed.ts`). Next.js loads `.env` itself; `tsx` does not.
 *
 * Host-provided environment variables always win: a value already present in
 * `process.env` is never overwritten. The file is intentionally parsed here so
 * the scripts don't need a dotenv dependency.
 */
export function loadLocalEnv(): void {
  const file = resolve(process.cwd(), ".env");
  if (!existsSync(file)) return;

  const text = readFileSync(file, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eq = line.indexOf("=");
    if (eq <= 0) continue;

    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eq + 1).trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted && value.length >= 2) value = value.slice(1, -1);

    if (process.env[key] === undefined) process.env[key] = value;
  }
}
