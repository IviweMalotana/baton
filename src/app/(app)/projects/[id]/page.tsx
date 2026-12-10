import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { can } from "@/lib/auth";
import { EditProjectForm } from "@/components/ProjectForms";

export const dynamic = "force-dynamic";

function formatDate(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function parseArray<T = unknown>(json: string | null | undefined): T[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

interface EntityField {
  name?: string;
  type?: string;
  nullable?: boolean;
  pk?: boolean;
  fk?: boolean;
}

interface EntityRelation {
  to?: string;
  kind?: string;
}

export default async function ProjectDetailPage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const user = await requireUser();
  const project = await db.project.findFirst({
    where: { id: params.id, companyId: user.companyId },
    include: {
      modules: { orderBy: { name: "asc" } },
      screens: { orderBy: { name: "asc" } },
      routes: { orderBy: [{ kind: "asc" }, { path: "asc" }] },
      components: { orderBy: { name: "asc" } },
      entities: { orderBy: { name: "asc" } },
      apis: { orderBy: [{ path: "asc" }, { method: "asc" }] },
      businessRules: { orderBy: { createdAt: "desc" }, take: 50 },
      journeys: { orderBy: { name: "asc" } },
      decisions: { orderBy: { decidedAt: "desc" }, take: 20 },
      requests: { orderBy: { createdAt: "desc" }, take: 8 },
      releases: { orderBy: { createdAt: "desc" }, take: 8 },
    },
  });
  if (!project) notFound();

  const canManage = can.manageCompany(user.role);
  const screensByRoute = new Map(
    project.screens
      .filter((screen) => screen.routeId)
      .map((screen) => [screen.routeId as string, screen])
  );

  return (
    <div className="page">
      <div className="small muted" style={{ marginBottom: 8 }}>
        <Link href="/projects">← Projects</Link>
      </div>

      <header className="page-head">
        <div>
          <p className="eyebrow">Project</p>
          <h1>{project.name}</h1>
          <p className="lede">
            <span className="mono">{project.slug}</span>
            {project.repoFullName ? ` · ${project.repoFullName}` : " · no repository"}
            {project.jiraProjectKey ? ` · Jira ${project.jiraProjectKey}` : ""}
          </p>
        </div>
        <span className={`badge ${project.baselineAt ? "ok" : "role"}`}>
          {project.baselineAt
            ? `Baseline ${formatDate(project.baselineAt)}`
            : "No baseline yet"}
        </span>
      </header>

      <div className="grid cols-3" style={{ marginBottom: 14 }}>
        <div className="stat">
          <div className="stat-label">Routes</div>
          <div className="stat-value">{project.routes.length}</div>
          <div className="stat-sub">{project.apis.length} API handlers</div>
        </div>
        <div className="stat">
          <div className="stat-label">Model</div>
          <div className="stat-value">{project.entities.length}</div>
          <div className="stat-sub">Entities · {project.components.length} components</div>
        </div>
        <div className="stat">
          <div className="stat-label">Linked work</div>
          <div className="stat-value">{project.requests.length}</div>
          <div className="stat-sub">
            {project.releases.length} release{project.releases.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {canManage && (
        <section className="panel">
          <div className="panel-head">
            <h2>Project settings</h2>
          </div>
          <div className="panel-body">
            <EditProjectForm
              project={{
                id: project.id,
                name: project.name,
                repoFullName: project.repoFullName,
                jiraProjectKey: project.jiraProjectKey,
              }}
            />
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2>Routes &amp; screens</h2>
          <span className="badge">{project.routes.length}</span>
        </div>
        <div className="panel-body">
          {project.routes.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              No routes discovered yet. Run “Extract design system” from Projects to
              scan the repository.
            </p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>Path</th>
                    <th>Kind</th>
                    <th>Method</th>
                    <th>Screen</th>
                  </tr>
                </thead>
                <tbody>
                  {project.routes.map((route) => (
                    <tr key={route.id}>
                      <td className="mono small">{route.path}</td>
                      <td className="small">{route.kind}</td>
                      <td className="small mono">{route.method}</td>
                      <td className="small">
                        {screensByRoute.get(route.id)?.name ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <div className="grid cols-2">
        <section className="panel">
          <div className="panel-head">
            <h2>Modules</h2>
            <span className="badge">{project.modules.length}</span>
          </div>
          <div className="panel-body">
            {project.modules.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>
                No modules yet.
              </p>
            ) : (
              <ul className="knowledge-list">
                {project.modules.map((module) => (
                  <li key={module.id}>
                    <div className="knowledge-main">
                      <div className="knowledge-title">{module.name}</div>
                      <p className="small muted">{module.summary}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Components</h2>
            <span className="badge">{project.components.length}</span>
          </div>
          <div className="panel-body">
            {project.components.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>
                No components yet.
              </p>
            ) : (
              <ul className="knowledge-list">
                {project.components.map((component) => (
                  <li key={component.id}>
                    <div className="knowledge-main">
                      <div className="knowledge-title">{component.name}</div>
                      <p className="small muted mono">{component.filePath || "—"}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Entities</h2>
          <span className="badge">{project.entities.length}</span>
        </div>
        <div className="panel-body stack">
          {project.entities.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              No Prisma entities discovered yet.
            </p>
          ) : (
            project.entities.map((entity) => {
              const fields = parseArray<EntityField>(entity.fields);
              const relations = parseArray<EntityRelation>(entity.relations);
              return (
                <div key={entity.id}>
                  <div className="section-heading">
                    {entity.name}
                    <span className="badge role">{fields.length} fields</span>
                  </div>
                  {entity.filePath && (
                    <p className="small muted mono" style={{ marginTop: -4 }}>
                      {entity.filePath}
                    </p>
                  )}
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {fields.map((field) => (
                      <span key={field.name} className="badge role mono small">
                        {field.name}:{field.type}
                        {field.pk ? " PK" : ""}
                        {field.fk ? " FK" : ""}
                      </span>
                    ))}
                  </div>
                  {relations.length > 0 && (
                    <p className="small muted" style={{ marginTop: 6 }}>
                      Relations:{" "}
                      {relations
                        .map((relation) => `${relation.kind ?? "to"} ${relation.to ?? "?"}`)
                        .join(" · ")}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      <div className="grid cols-2">
        <section className="panel">
          <div className="panel-head">
            <h2>APIs</h2>
            <span className="badge">{project.apis.length}</span>
          </div>
          <div className="panel-body">
            {project.apis.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>
                No API handlers discovered yet.
              </p>
            ) : (
              <ul className="knowledge-list">
                {project.apis.map((api) => (
                  <li key={api.id}>
                    <div className="knowledge-main">
                      <div className="knowledge-title mono">
                        {api.method} {api.path}
                      </div>
                      <p className="small muted">{api.summary || api.filePath}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Business rules &amp; journeys</h2>
            <span className="badge">
              {project.businessRules.length + project.journeys.length}
            </span>
          </div>
          <div className="panel-body stack">
            {project.businessRules.length === 0 && project.journeys.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>
                No business rules or journeys recorded yet.
              </p>
            ) : (
              <>
                {project.businessRules.map((rule) => (
                  <p key={rule.id} className="small" style={{ margin: 0 }}>
                    <span className="badge role">rule</span> {rule.rule}
                    <span className="muted"> · {rule.source}</span>
                  </p>
                ))}
                {project.journeys.map((journey) => (
                  <p key={journey.id} className="small" style={{ margin: 0 }}>
                    <span className="badge role">journey</span> {journey.name}
                    {journey.outcome ? ` — ${journey.outcome}` : ""}
                  </p>
                ))}
              </>
            )}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Requests &amp; releases</h2>
        </div>
        <div className="panel-body">
          {project.requests.length === 0 && project.releases.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              Nothing linked yet.
            </p>
          ) : (
            <ul className="knowledge-list">
              {project.requests.map((request) => (
                <li key={request.id}>
                  <div className="knowledge-main">
                    <div className="knowledge-title">
                      <Link href={`/requests/${request.id}`}>{request.title}</Link>
                    </div>
                    <p className="small muted">
                      {request.status} · {formatDate(request.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
              {project.releases.map((release) => (
                <li key={release.id}>
                  <div className="knowledge-main">
                    <div className="knowledge-title">
                      Release {release.version}
                    </div>
                    <p className="small muted">
                      {release.publishedAt
                        ? `Published ${formatDate(release.publishedAt)}`
                        : "Draft"}{" "}
                      · {formatDate(release.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
