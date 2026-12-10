import Link from "next/link";
import { requireUser } from "@/lib/guards";
import { db } from "@/lib/db";
import { DesignPrototype } from "@/components/DesignPrototype";
import {
  designVersionById,
  designVersionHistory,
  latestDesignVersion,
} from "@/lib/design/graph";

export const dynamic = "force-dynamic";

function shortDate(iso: string): string {
  return new Date(iso).toLocaleString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function DesignPage(
  props: {
    searchParams?: Promise<{ version?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  const [requested, latest, history, proposalRows] = await Promise.all([
    searchParams?.version
      ? designVersionById(user.companyId, searchParams.version)
      : Promise.resolve(null),
    latestDesignVersion(user.companyId),
    designVersionHistory(user.companyId),
    db.designProposal.findMany({
      where: { companyId: user.companyId },
      orderBy: { updatedAt: "desc" },
      take: 25,
      select: {
        id: true,
        requestId: true,
        status: true,
        version: true,
        summary: true,
        diffJson: true,
        model: true,
        baseVersionId: true,
        createdAt: true,
        request: { select: { title: true } },
      },
    }),
  ]);
  const version = requested ?? latest;
  const graph = version?.graph ?? null;

  // One row per request: the latest proposal is the live proposed truth.
  const seenRequests = new Set<string>();
  const proposals = proposalRows
    .filter((proposal) => {
      if (seenRequests.has(proposal.requestId)) return false;
      seenRequests.add(proposal.requestId);
      return true;
    })
    .slice(0, 8)
    .map((proposal) => {
      let changes = 0;
      try {
        const parsed = JSON.parse(proposal.diffJson) as unknown;
        changes = Array.isArray(parsed) ? parsed.length : 0;
      } catch {
        changes = 0;
      }
      return { ...proposal, changes };
    });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Design truth</p>
          <h1>Design</h1>
          <p className="lede">
            What the code actually does. This is read-only: there is no manual
            design editor. A new version comes from a code change or, later, a
            user-story proposal.
          </p>
        </div>
        <Link href="/connections" className="btn secondary">
          Baseline
        </Link>
      </header>

      {!graph ? (
        <section className="panel">
          <div className="panel-body">
            <p className="small muted" style={{ margin: 0 }}>
              No design version yet. Run the repository baseline in{" "}
              <Link href="/connections">Connections</Link> or{" "}
              <Link href="/projects">Projects</Link>; the first scan creates the
              current truth.
            </p>
          </div>
        </section>
      ) : (
        <>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Current truth</h2>
                <p className="small muted" style={{ margin: 0 }}>
                  {version?.label} · version {version?.hash.slice(0, 8)} ·{" "}
                  {version && shortDate(version.createdAt)} · source:{" "}
                  {version?.source}
                </p>
              </div>
              <span className="badge">{graph.repo}</span>
            </div>
            <div className="panel-body">
              <div className="admin-stats" style={{ marginBottom: 18 }}>
                <div className="admin-stat">
                  <span className="small muted">Screens</span>
                  <strong>{graph.counts.screens}</strong>
                </div>
                <div className="admin-stat">
                  <span className="small muted">Routes</span>
                  <strong>{graph.counts.routes}</strong>
                </div>
                <div className="admin-stat">
                  <span className="small muted">Components</span>
                  <strong>{graph.counts.components}</strong>
                </div>
                <div className="admin-stat">
                  <span className="small muted">Entities</span>
                  <strong>{graph.counts.entities}</strong>
                </div>
                <div className="admin-stat">
                  <span className="small muted">APIs</span>
                  <strong>{graph.counts.apis}</strong>
                </div>
                <div className="admin-stat">
                  <span className="small muted">Modules</span>
                  <strong>{graph.counts.modules}</strong>
                </div>
              </div>
              <p className="small muted" style={{ marginTop: 0 }}>
                A structural walkthrough generated from the code. It shows the
                screens, states and available components; it is not a pixel
                design.
              </p>
              <DesignPrototype
                screens={graph.screens}
                components={graph.components.map((component) => component.name)}
              />
            </div>
          </section>

          <section className="panel" style={{ marginTop: 14 }}>
            <div className="panel-head">
              <h2>Screens</h2>
              <span className="badge">{graph.screens.length}</span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Screen</th>
                    <th>Route</th>
                    <th>Purpose</th>
                    <th>States</th>
                    <th>Confidence</th>
                  </tr>
                </thead>
                <tbody>
                  {graph.screens.map((screen) => (
                    <tr key={screen.id}>
                      <td>{screen.name}</td>
                      <td className="mono small">{screen.route ?? "—"}</td>
                      <td className="small">{screen.purpose || "—"}</td>
                      <td className="small">
                        {screen.states.length ? screen.states.join(", ") : "—"}
                      </td>
                      <td className="small">{screen.confidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" style={{ marginTop: 14 }}>
            <div className="panel-head">
              <h2>Components</h2>
              <span className="badge">{graph.components.length}</span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>File</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {graph.components.map((component) => (
                    <tr key={component.id}>
                      <td>{component.name}</td>
                      <td className="mono small">{component.filePath || "—"}</td>
                      <td className="small">{component.summary || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" style={{ marginTop: 14 }}>
            <div className="panel-head">
              <h2>Routes and APIs</h2>
              <span className="badge">
                {graph.routes.length + graph.apis.length}
              </span>
            </div>
            <div className="panel-body">
              <div className="grid cols-2">
                <div>
                  <h3 className="small muted">Routes</h3>
                  <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
                    {graph.routes.map((route) => (
                      <li key={`${route.kind}-${route.method}-${route.path}`}>
                        <span className="mono">{route.path}</span>{" "}
                        <span className="muted">{route.kind}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="small muted">APIs</h3>
                  <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
                    {graph.apis.map((api) => (
                      <li key={`${api.method}-${api.path}`}>
                        <span className="mono">
                          {api.method} {api.path}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </section>

          <section className="panel" style={{ marginTop: 14 }}>
            <div className="panel-head">
              <h2>Entities</h2>
              <span className="badge">{graph.entities.length}</span>
            </div>
            <div className="panel-body">
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {graph.entities.map((entity) => (
                  <span key={entity.name} className="badge">
                    {entity.name}
                  </span>
                ))}
              </div>
            </div>
          </section>
        </>
      )}

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <div>
            <h2>Proposals</h2>
            <p className="small muted" style={{ margin: 0 }}>
              Proposed truth per request, generated from the request text on top
              of a code version. No manual design editing.
            </p>
          </div>
          <span className="badge">{proposals.length}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          {proposals.length === 0 ? (
            <div className="panel-body">
              <p className="small muted" style={{ margin: 0 }}>
                No proposals yet. One is generated when a request's BRD is ready.
              </p>
            </div>
          ) : (
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Proposal</th>
                  <th>Changes</th>
                  <th>Base</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {proposals.map((proposal) => (
                  <tr key={proposal.id}>
                    <td>
                      <Link href={`/requests/${proposal.requestId}`}>
                        {proposal.request.title}
                      </Link>
                    </td>
                    <td className="small">
                      {proposal.status} · v{proposal.version}
                    </td>
                    <td className="small">{proposal.changes}</td>
                    <td className="small">
                      {proposal.baseVersionId ? (
                        <Link href={`/design?version=${proposal.baseVersionId}`}>
                          {proposal.baseVersionId.slice(0, 8)}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {version && proposal.baseVersionId !== version.id && (
                        <span className="badge" style={{ marginLeft: 6 }}>
                          behind current
                        </span>
                      )}
                    </td>
                    <td className="small">
                      {proposal.model === "fallback" ? "deterministic" : "model"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-head">
          <h2>Version history</h2>
          <span className="badge">{history.length}</span>
        </div>
        <div className="panel-body">
          {history.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              No versions yet.
            </p>
          ) : (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {history.map((item) => (
                <li key={item.id} style={{ marginBottom: 6 }}>
                  <Link href={`/design?version=${item.id}`}>
                    {item.label}
                  </Link>{" "}
                  <span className="muted">
                    {item.hash.slice(0, 8)} · {shortDate(item.createdAt)}
                  </span>
                  {version?.id === item.id && (
                    <span className="badge" style={{ marginLeft: 8 }}>
                      viewing
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
