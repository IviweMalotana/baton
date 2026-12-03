"use client";

import { useEffect, useRef } from "react";
import { useFormState, useFormStatus } from "react-dom";
import {
  addCompanyAssetState,
  type AssetState,
} from "@/app/actions/assets";

export interface AssetKindOption {
  value: string;
  label: string;
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending}>
      {pending ? "Saving…" : "Add asset"}
    </button>
  );
}

/**
 * The add form. The surrounding section heading and explanatory line live in
 * `/knowledge` so the form stays a bare, rule-based block rather than a card.
 */
export function AddAssetForm({ kinds }: { kinds: AssetKindOption[] }) {
  const [state, action] = useFormState<AssetState, FormData>(
    addCompanyAssetState,
    undefined
  );
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.saved) ref.current?.reset();
  }, [state]);

  return (
    <form action={action} ref={ref} className="stack">
      <div className="two-col">
        <label className="field">
          <span>Kind</span>
          <select name="kind" defaultValue="design-rule">
            {kinds.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Title</span>
          <input name="title" placeholder="Buttons: do / don't" required />
        </label>
      </div>

      <label className="field">
        <span>Hosted URL (optional)</span>
        <input
          name="url"
          type="url"
          inputMode="url"
          placeholder="https://www.figma.com/file/…"
        />
      </label>

      <label className="field">
        <span>Description (optional)</span>
        <input
          name="description"
          placeholder="What this asset is and where it applies."
        />
      </label>

      <label className="field">
        <span>Content (optional)</span>
        <textarea
          name="content"
          rows={4}
          placeholder={"Do: use sentence case for every button.\nDon't: use all caps or exclamation marks."}
        />
      </label>

      <label className="field">
        <span>Text file (optional, up to 200 KB)</span>
        <input
          type="file"
          name="file"
          accept=".txt,.md,.markdown,.csv,.json,.html,.css,.yaml,.yml,text/*,application/json"
        />
        <span className="muted small">
          TXT, MD, CSV, JSON, HTML, CSS or YAML is read into the content field.
          Images and binary files are rejected — upload a hosted URL instead.
        </span>
      </label>

      <p className="muted small">
        Provide a URL, paste content, or upload a text file — at least one.
      </p>

      {state?.error && <p className="error-text">{state.error}</p>}
      {state?.saved && <p className="ok-text">Saved.</p>}

      <div>
        <SubmitButton />
      </div>
    </form>
  );
}
