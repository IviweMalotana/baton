"use client";

import { useState } from "react";

interface DesignScreen {
  id: string;
  name: string;
  route: string | null;
  purpose: string;
  states: string[];
  confidence: string;
}

/**
 * A code-derived screen walkthrough. It is a structural representation of the
 * screens the scanner found, not a pixel design and not editable. Only a code
 * change (new baseline) or, later, a user-story proposal can change it.
 */
export function DesignPrototype({
  screens,
  components,
}: {
  screens: DesignScreen[];
  components: string[];
}) {
  const [active, setActive] = useState(0);
  if (screens.length === 0) {
    return (
      <p className="small muted" style={{ margin: 0 }}>
        No screens were indexed. Run the baseline after the repository scan.
      </p>
    );
  }

  const screen = screens[Math.min(active, screens.length - 1)];
  const referenced = components.slice(0, 10);

  return (
    <div className="design-proto">
      <div className="design-proto-nav" aria-label="Screens">
        {screens.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={`design-proto-tab${index === active ? " active" : ""}`}
            onClick={() => setActive(index)}
          >
            <span className="small">{item.name}</span>
            <span className="small muted">{item.route ?? "no route"}</span>
          </button>
        ))}
      </div>

      <div className="design-proto-canvas">
        <div className="design-proto-bar">
          <span className="small muted">{screen.route ?? "screen"}</span>
          <span className="badge">{screen.confidence}</span>
        </div>
        <div className="design-proto-body">
          <p className="eyebrow" style={{ margin: 0 }}>
            Screen
          </p>
          <h2 style={{ margin: "6px 0 8px" }}>{screen.name}</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            {screen.purpose || "Derived from the route and the components the code uses."}
          </p>

          <div className="row" style={{ gap: 6, flexWrap: "wrap", margin: "14px 0" }}>
            {(screen.states.length ? screen.states : ["default"]).map((state) => (
              <span key={state} className="badge">
                {state}
              </span>
            ))}
          </div>

          <div className="design-wireframe" aria-hidden>
            <div className="design-wireframe-bar">
              <span />
              <span />
              <span />
            </div>
            <div className="design-wireframe-title" />
            <div className="design-wireframe-row">
              <div className="design-wireframe-block wide">
                <span className="small muted">Primary content</span>
              </div>
              <div className="design-wireframe-block">
                <span className="small muted">Actions</span>
              </div>
            </div>
            <div className="design-wireframe-block tall">
              <span className="small muted">Data / list / form area</span>
            </div>
          </div>

          {referenced.length > 0 && (
            <p className="small muted" style={{ marginTop: 14 }}>
              Components available in the code: {referenced.join(", ")}
              {components.length > referenced.length ? "…" : ""}.
            </p>
          )}

          <div className="row" style={{ gap: 8, marginTop: 14 }}>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setActive((value) => Math.max(0, value - 1))}
              disabled={active === 0}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={() =>
                setActive((value) => Math.min(screens.length - 1, value + 1))
              }
              disabled={active >= screens.length - 1}
            >
              Next
            </button>
            <span className="small muted" style={{ alignSelf: "center" }}>
              {active + 1} / {screens.length}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
