import { db } from "../db";

/**
 * The current design truth is derived from the codebase, not a design file.
 *
 * A version is an immutable snapshot of the knowledge model: screens, routes,
 * components, entities and APIs. It is created only by a baseline (code) or,
 * later, by a user-story proposal. There is no manual design editor.
 */

export interface DesignGraph {
  repo: string;
  capturedAt: string;
  screens: Array<{
    id: string;
    name: string;
    route: string | null;
    purpose: string;
    states: string[];
    confidence: string;
  }>;
  routes: Array<{ path: string; kind: string; method: string }>;
  components: Array<{ id: string; name: string; filePath: string; summary: string }>;
  entities: Array<{ name: string; fields: unknown; relations: unknown; filePath: string }>;
  apis: Array<{ method: string; path: string; summary: string }>;
  modules: Array<{ name: string; summary: string }>;
  counts: {
    screens: number;
    routes: number;
    components: number;
    entities: number;
    apis: number;
    modules: number;
  };
}

function parse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function buildDesignGraph(
  companyId: string,
  projectId: string,
  repo: string
): Promise<DesignGraph> {
  const [screens, routes, components, entities, apis, modules] = await Promise.all([
    db.screen.findMany({ where: { projectId }, orderBy: { name: "asc" } }),
    db.route.findMany({ where: { projectId }, orderBy: { path: "asc" } }),
    db.uiComponent.findMany({ where: { projectId }, orderBy: { name: "asc" } }),
    db.entity.findMany({ where: { projectId }, orderBy: { name: "asc" } }),
    db.api.findMany({ where: { projectId }, orderBy: { path: "asc" } }),
    db.module.findMany({ where: { projectId }, orderBy: { name: "asc" } }),
  ]);

  const routeById = new Map(routes.map((route) => [route.id, route.path]));

  return {
    repo,
    capturedAt: new Date().toISOString(),
    screens: screens.map((screen) => ({
      id: screen.id,
      name: screen.name,
      route: screen.routeId ? routeById.get(screen.routeId) ?? null : null,
      purpose: screen.purpose,
      states: parse<string[]>(screen.states, []),
      confidence: screen.confidence,
    })),
    routes: routes.map((route) => ({
      path: route.path,
      kind: route.kind,
      method: route.method,
    })),
    components: components.map((component) => ({
      id: component.id,
      name: component.name,
      filePath: component.filePath,
      summary: component.summary,
    })),
    entities: entities.map((entity) => ({
      name: entity.name,
      fields: parse(entity.fields, []),
      relations: parse(entity.relations, []),
      filePath: entity.filePath,
    })),
    apis: apis.map((api) => ({
      method: api.method,
      path: api.path,
      summary: api.summary,
    })),
    modules: modules.map((module) => ({
      name: module.name,
      summary: module.summary,
    })),
    counts: {
      screens: screens.length,
      routes: routes.length,
      components: components.length,
      entities: entities.length,
      apis: apis.length,
      modules: modules.length,
    },
  };
}

export function graphHash(graph: DesignGraph): string {
  // Pure, deterministic hash (FNV-1a x2) so this module stays safe in every
  // bundle. It is an identity for "did the graph change", not a security hash.
  // The capture time is excluded so an unchanged scan keeps the same version.
  const { capturedAt: _capturedAt, ...stable } = graph;
  const text = JSON.stringify(stable);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b ^ code, 16777619);
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

/** Record a version only when the graph changed. Returns the version row. */
export async function recordDesignVersion(args: {
  companyId: string;
  projectId: string;
  repo: string;
  label?: string;
}) {
  const graph = await buildDesignGraph(args.companyId, args.projectId, args.repo);
  const hash = graphHash(graph);

  const latest = await db.designVersion.findFirst({
    where: { companyId: args.companyId, projectId: args.projectId },
    orderBy: { createdAt: "desc" },
    select: { id: true, hash: true },
  });
  if (latest?.hash === hash) return { version: latest, graph, created: false };

  const version = await db.designVersion.create({
    data: {
      companyId: args.companyId,
      projectId: args.projectId,
      label: args.label ?? `Code snapshot ${new Date().toISOString().slice(0, 10)}`,
      source: "code",
      graphJson: JSON.stringify(graph),
      hash,
    },
    select: { id: true, hash: true, createdAt: true, label: true },
  });
  return { version, graph, created: true };
}

export async function latestDesignVersion(companyId: string, projectId?: string | null) {
  const version = await db.designVersion.findFirst({
    where:
      projectId === undefined
        ? { companyId }
        : { companyId, projectId: projectId ?? null },
    orderBy: { createdAt: "desc" },
  });
  if (!version) return null;
  return {
    id: version.id,
    projectId: version.projectId,
    label: version.label,
    source: version.source,
    hash: version.hash,
    createdAt: version.createdAt.toISOString(),
    graph: parse<DesignGraph | null>(version.graphJson, null),
  };
}

export async function designVersionHistory(companyId: string, limit = 12) {
  const rows = await db.designVersion.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      projectId: true,
      label: true,
      hash: true,
      createdAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    label: row.label,
    hash: row.hash,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function designVersionById(companyId: string, id: string) {
  const version = await db.designVersion.findFirst({
    where: { id, companyId },
  });
  if (!version) return null;
  return {
    id: version.id,
    projectId: version.projectId,
    label: version.label,
    source: version.source,
    hash: version.hash,
    createdAt: version.createdAt.toISOString(),
    graph: parse<DesignGraph | null>(version.graphJson, null),
  };
}
