import { getDefaultBranch, getFile, getTree, type GhClient } from "../github";
import { db } from "../db";

/**
 * Lightweight, deterministic product-knowledge scanner.
 *
 * This is deliberately framework-shaped rather than pretending to fully
 * understand every language. It reads the repository tree (and a few key files)
 * and populates the Project knowledge model for Next.js-style apps:
 *
 *  - Routes/Screens from App Router `page.tsx` and Pages Router pages
 *  - APIs from App Router `route.ts` handlers (plus detected HTTP methods)
 *  - Components from `components/` files
 *  - Entities from `prisma/schema.prisma` model blocks
 *  - Modules from the first route segment
 *
 * It never deletes existing rows; the scanner is additive/idempotent so human
 * edits and agent output are not wiped by a re-scan.
 */

export interface BaselineScanResult {
  repo: string;
  projects: number;
  routes: number;
  screens: number;
  apis: number;
  components: number;
  entities: number;
  modules: number;
}

export interface ParsedRoute {
  path: string;
  kind: "page" | "api";
  method: string;
  file: string;
}

interface ParsedEntity {
  name: string;
  fields: Array<{ name: string; type: string; nullable: boolean; pk: boolean; fk: boolean }>;
  relations: Array<{ to: string; kind: string }>;
  filePath: string;
}

const MAX_TREE = 4000;
const MAX_API_FILES = 80;
const MAX_COMPONENT_FILES = 120;

/** Remove route groups, dynamic params and catch-alls from a Next.js path. */
export function routeFromSegments(segments: string[]): string {
  const cleaned = segments
    .filter((segment) => segment && !/^\(.+\)$/.test(segment))
    .map((segment) => {
      if (/^\[\[\.\.\..+\]\]$/.test(segment)) return "*";
      if (/^\[\.\.\..+\]$/.test(segment)) return "*";
      if (/^\[.+\]$/.test(segment)) return ":id";
      return segment;
    });
  return `/${cleaned.join("/")}`.replace(/\/+$/, "") || "/";
}

export function appRoutePath(file: string): string | null {
  // src/app/(group)/orders/[id]/page.tsx -> /orders/:id
  // src/app/page.tsx -> /
  const match = /(?:^|\/)(?:src\/)?app\/(?:(.*)\/)?(?:page|route)\.(?:tsx?|jsx?)$/.exec(file);
  if (!match) return null;
  const segments = (match[1] ?? "").split("/").filter(Boolean);
  return routeFromSegments(segments);
}

export function pagesRoutePath(file: string): string | null {
  // src/pages/orders/[id].tsx -> /orders/:id
  const match = /(?:^|\/)(?:src\/)?pages\/(.+)\.(?:tsx?|jsx?)$/.exec(file);
  if (!match) return null;
  const withoutIndex = match[1].replace(/\/?index$/, "") || "";
  if (withoutIndex.startsWith("_") || withoutIndex.startsWith("api/")) {
    return null;
  }
  return routeFromSegments(withoutIndex.split("/"));
}

function detectMethods(source: string): string[] {
  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].filter((method) =>
    new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b|export\\s+const\\s+${method}\\b`).test(
      source
    )
  );
  return methods.length > 0 ? methods : ["GET"];
}

function isSourcePath(path: string): boolean {
  return /\.(tsx?|jsx?|css|scss|prisma)$/i.test(path);
}

function isIgnored(path: string): boolean {
  return /^(node_modules|\.next|dist|build|coverage|public\/artifacts|requirements)\//.test(path);
}

function titleFromPath(path: string): string {
  if (path === "/") return "Home";
  return path;
}

const PRISMA_SCALARS = new Set([
  "String",
  "Boolean",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "DateTime",
  "Json",
  "Bytes",
]);

/** Parse Prisma models into an ERD-ish entity list. */
export function parsePrismaEntities(source: string, filePath = "prisma/schema.prisma"): ParsedEntity[] {
  const entities: ParsedEntity[] = [];
  const modelRe = /model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\n\}/g;
  let match: RegExpExecArray | null;
  while ((match = modelRe.exec(source))) {
    const name = match[1];
    const body = match[2];
    const fields: ParsedEntity["fields"] = [];
    const relations: ParsedEntity["relations"] = [];
    const lines = body
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("//") && !line.startsWith("@@"));
    // Scalar columns named in a relation's `fields: [...]` are foreign keys,
    // even though the @relation attribute lives on the relation field line.
    const foreignKeyFields = new Set<string>();
    for (const line of lines) {
      const matchFields = /@relation\([^)]*fields:\s*\[([^\]]+)\]/.exec(line);
      if (matchFields) {
        for (const name of matchFields[1].split(",")) {
          foreignKeyFields.add(name.trim());
        }
      }
    }
    for (const line of lines) {
      const field = /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\])?(\?)?/.exec(
        line
      );
      if (!field) continue;
      const [, fieldName, type] = field;
      const relationMatch = /@relation\([^)]*fields:\s*\[([^\]]+)\]/.exec(line);
      if (!PRISMA_SCALARS.has(type) && /^[A-Z]/.test(type)) {
        relations.push({
          to: type,
          kind: relationMatch ? "owns" : "references",
        });
      }
      fields.push({
        name: fieldName,
        type: `${type}${field[3] ?? ""}${field[4] ?? ""}`,
        nullable: Boolean(field[4]),
        pk: /@id\b|@@id\b/.test(line),
        fk: foreignKeyFields.has(fieldName) || Boolean(relationMatch),
      });
    }
    entities.push({ name, fields, relations, filePath });
  }
  return entities;
}

export function collectRoutes(paths: string[], sources: Map<string, string>): ParsedRoute[] {
  const routes: ParsedRoute[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    if (isIgnored(path) || !isSourcePath(path)) continue;
    const isApi = /(?:^|\/)route\.(?:tsx?|jsx?)$/.test(path);
    const isAppPage = /(?:^|\/)page\.(?:tsx?|jsx?)$/.test(path);
    const isPagesPage = /(?:^|\/)pages\/.+\.(?:tsx?|jsx?)$/.test(path);
    if (!isApi && !isAppPage && !isPagesPage) continue;

    const routePath = isAppPage || isApi ? appRoutePath(path) : pagesRoutePath(path);
    if (!routePath) continue;

    const file = sources.get(path) ?? "";
    const methods = isApi ? detectMethods(file) : ["GET"];
    for (const method of methods) {
      const key = `${isApi ? "api" : "page"}:${method}:${routePath}`;
      if (seen.has(key)) continue;
      seen.add(key);
      routes.push({ path: routePath, kind: isApi ? "api" : "page", method, file: path });
    }
  }
  return routes;
}

function collectComponents(paths: string[]): string[] {
  return paths
    .filter(
      (path) =>
        !isIgnored(path) &&
        /\/(?:components?|ui)\/.+\.(?:tsx?|jsx?)$/i.test(path) &&
        !/(?:^|\/)(?:index|layout|page)\.(?:tsx?|jsx?)$/i.test(path)
    )
    .map((path) => path.split("/").pop()?.replace(/\.(tsx?|jsx?)$/i, "") ?? "")
    .filter(Boolean)
    .slice(0, MAX_COMPONENT_FILES);
}

/** Scan one repo and upsert the knowledge model for every matching project. */
export async function scanRepoBaseline(args: {
  client: GhClient;
  companyId: string;
  repoFullName: string;
}): Promise<BaselineScanResult> {
  const projects = await db.project.findMany({
    where: { companyId: args.companyId, repoFullName: args.repoFullName },
    select: { id: true },
  });
  if (projects.length === 0) {
    return {
      repo: args.repoFullName,
      projects: 0,
      routes: 0,
      screens: 0,
      apis: 0,
      components: 0,
      entities: 0,
      modules: 0,
    };
  }

  const { base } = await getDefaultBranch(args.client);
  const { entries } = await getTree(args.client, base);
  const paths = entries
    .filter((entry) => entry.type === "blob")
    .map((entry) => entry.path)
    .filter((path) => !isIgnored(path))
    .slice(0, MAX_TREE);

  // Read only the files we actually parse.
  const sourcePaths = new Set<string>();
  for (const path of paths) {
    if (/(?:^|\/)route\.(?:tsx?|jsx?)$/.test(path)) {
      if (sourcePaths.size < MAX_API_FILES) sourcePaths.add(path);
    } else if (/prisma\/schema\.prisma$/.test(path)) {
      sourcePaths.add(path);
    }
  }
  const sources = new Map<string, string>();
  for (const path of sourcePaths) {
    const file = await getFile(args.client, path, base);
    if (file) sources.set(path, file.contents);
  }

  const routes = collectRoutes(paths, sources);
  const components = collectComponents(paths);
  const schema = [...sources.entries()].find(([path]) => /prisma\/schema\.prisma$/.test(path))?.[1];
  const entities = schema ? parsePrismaEntities(schema) : [];

  let routeCount = 0;
  let screenCount = 0;
  let apiCount = 0;
  let componentCount = 0;
  let entityCount = 0;
  let moduleCount = 0;

  for (const project of projects) {
    const moduleNames = new Set<string>();

    for (const route of routes) {
      const saved = await db.route.upsert({
        where: {
          projectId_kind_method_path: {
            projectId: project.id,
            kind: route.kind,
            method: route.method,
            path: route.path,
          },
        },
        create: {
          projectId: project.id,
          path: route.path,
          method: route.method,
          kind: route.kind,
          evidence: JSON.stringify({ files: [route.file], notes: "scanner" }),
        },
        update: { evidence: JSON.stringify({ files: [route.file], notes: "scanner" }) },
      });
      routeCount++;
      if (route.kind === "api") {
        await db.api.upsert({
          where: {
            projectId_method_path: {
              projectId: project.id,
              method: route.method,
              path: route.path,
            },
          },
          create: {
            projectId: project.id,
            method: route.method,
            path: route.path,
            summary: "Detected API handler",
            filePath: route.file,
          },
          update: { filePath: route.file, summary: "Detected API handler" },
        });
        apiCount++;
      } else {
        const name = titleFromPath(route.path);
        await db.screen.upsert({
          where: { projectId_name: { projectId: project.id, name } },
          create: {
            projectId: project.id,
            name,
            routeId: saved.id,
            purpose: `Page at ${route.path}`,
            states: JSON.stringify(["loading", "empty", "error", "success"]),
            evidence: JSON.stringify({ files: [route.file] }),
            confidence: "observed",
          },
          update: {
            routeId: saved.id,
            purpose: `Page at ${route.path}`,
            evidence: JSON.stringify({ files: [route.file] }),
            confidence: "observed",
          },
        });
        screenCount++;
      }

      const segment = route.path.split("/").filter(Boolean)[0];
      if (segment && !segment.startsWith(":")) moduleNames.add(segment);
    }

    for (const name of components) {
      await db.uiComponent.upsert({
        where: { projectId_name: { projectId: project.id, name } },
        create: {
          projectId: project.id,
          name,
          filePath: paths.find((path) => path.endsWith(`/${name}.tsx`) || path.endsWith(`/${name}.jsx`)) ?? "",
          summary: "Scanner-discovered component",
        },
        update: {},
      });
      componentCount++;
    }

    for (const entity of entities) {
      await db.entity.upsert({
        where: { projectId_name: { projectId: project.id, name: entity.name } },
        create: {
          projectId: project.id,
          name: entity.name,
          fields: JSON.stringify(entity.fields),
          relations: JSON.stringify(entity.relations),
          filePath: entity.filePath,
        },
        update: {
          fields: JSON.stringify(entity.fields),
          relations: JSON.stringify(entity.relations),
          filePath: entity.filePath,
        },
      });
      entityCount++;
    }

    for (const name of moduleNames) {
      await db.module.upsert({
        where: { projectId_name: { projectId: project.id, name } },
        create: {
          projectId: project.id,
          name,
          summary: `Routes under /${name}`,
          evidence: JSON.stringify({ notes: "scanner", files: [] }),
        },
        update: { summary: `Routes under /${name}` },
      });
      moduleCount++;
    }

    await db.project.update({
      where: { id: project.id },
      data: { baselineAt: new Date() },
    });
  }

  return {
    repo: args.repoFullName,
    projects: projects.length,
    routes: routeCount,
    screens: screenCount,
    apis: apiCount,
    components: componentCount,
    entities: entityCount,
    modules: moduleCount,
  };
}
