"use client";

import { useFormState, useFormStatus } from "react-dom";
import {
  READING_LEVELS,
  WRITING_LENGTHS,
  WRITING_PERSONS,
  WRITING_TONES,
  resolveWritingStyle,
  type WritingStyle,
} from "@/lib/writing-style";
import {
  saveWritingStyleSettings,
  type CompanyFormState,
} from "@/app/actions/company";

function SubmitButton({ disabled }: { disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending || disabled}>
      {pending ? "Saving…" : "Save style"}
    </button>
  );
}

const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function WritingStyleForm({
  style,
  canManage,
}: {
  style: WritingStyle;
  canManage: boolean;
}) {
  const [state, action] = useFormState<CompanyFormState, FormData>(
    saveWritingStyleSettings,
    undefined
  );
  const resolved = resolveWritingStyle(style);

  return (
    <form action={action} className="panel" id="writing-style">
      <div className="panel-head">
        <div>
          <h2>Writing style</h2>
          <p className="muted small">
            How MyLittleBA writes BRDs, discovery questions, plans and release notes.
          </p>
        </div>
        <span className="badge">{resolved.label}</span>
      </div>
      <div className="panel-body stack">
        <div className="grid cols-2">
          <label className="field">
            <span>Tone</span>
            <select name="tone" defaultValue={style.tone} disabled={!canManage}>
              {WRITING_TONES.map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Person</span>
            <select name="person" defaultValue={style.person} disabled={!canManage}>
              {WRITING_PERSONS.map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Length</span>
            <select name="length" defaultValue={style.length} disabled={!canManage}>
              {WRITING_LENGTHS.map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Reading level</span>
            <select
              name="readingLevel"
              defaultValue={style.readingLevel}
              disabled={!canManage}
            >
              {READING_LEVELS.map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid cols-2">
          <label className="field">
            <span>Never use these phrases</span>
            <textarea
              name="bannedPhrases"
              defaultValue={style.bannedPhrases.join("\n")}
              placeholder={"leverage\nsynergy\nbest-in-class"}
              disabled={!canManage}
            />
          </label>
          <label className="field">
            <span>Preferred terms</span>
            <textarea
              name="preferredTerms"
              defaultValue={style.preferredTerms.join("\n")}
              placeholder={"customer, not user\ninvoice, not bill"}
              disabled={!canManage}
            />
          </label>
        </div>

        <label className="field">
          <span>Sample voice</span>
          <textarea
            name="sample"
            defaultValue={style.sample}
            placeholder="Paste a short paragraph that sounds like your company."
            disabled={!canManage}
          />
        </label>

        {state?.error && <p className="error-text">{state.error}</p>}
        {state?.ok && <p className="ok-text">{state.ok}</p>}

        {canManage && (
          <div>
            <SubmitButton />
          </div>
        )}
      </div>
    </form>
  );
}
