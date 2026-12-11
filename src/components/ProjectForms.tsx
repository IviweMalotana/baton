"use client";

import { useFormState, useFormStatus } from "react-dom";
import {
  createProject,
  updateProject,
  type ProjectFormState,
} from "@/app/actions/projects";

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}

function ProjectFields({
  project,
  compact,
}: {
  project?: {
    name: string;
    repoFullName: string | null;
    jiraProjectKey: string | null;
    figmaFileKey?: string | null;
    figmaPrototypeUrl?: string | null;
  };
  compact?: boolean;
}) {
  return (
    <div className={compact ? "stack" : "grid cols-3"}>
      <label className="field">
        <span>Name</span>
        <input name="name" defaultValue={project?.name ?? ""} placeholder="Acme Storefront" required />
      </label>
      <label className="field">
        <span>Repository</span>
        <input
          name="repoFullName"
          defaultValue={project?.repoFullName ?? ""}
          placeholder="acme/storefront"
        />
      </label>
      <label className="field">
        <span>Jira project key</span>
        <input
          name="jiraProjectKey"
          defaultValue={project?.jiraProjectKey ?? ""}
          placeholder="ACME"
        />
      </label>
      <label className="field">
        <span>Figma file</span>
        <input
          name="figmaFileKey"
          defaultValue={project?.figmaFileKey ?? ""}
          placeholder="https://www.figma.com/file/..."
        />
      </label>
      <label className="field">
        <span>Existing prototype URL</span>
        <input
          name="figmaPrototypeUrl"
          defaultValue={project?.figmaPrototypeUrl ?? ""}
          placeholder="https://www.figma.com/proto/..."
        />
      </label>
    </div>
  );
}

export function CreateProjectForm() {
  const [state, action] = useFormState<ProjectFormState, FormData>(
    createProject,
    undefined
  );

  return (
    <form action={action} className="stack">
      <ProjectFields />
      <p className="small muted" style={{ marginTop: -6 }}>
        The repository should be one connected to this workspace. The Jira key is
        the project MyLittleBA files delivery tickets under.
      </p>
      {state?.error && <p className="error-text">{state.error}</p>}
      {state?.saved && <p className="ok-text">Project added.</p>}
      <div>
        <SubmitButton label="Add project" pendingLabel="Adding…" />
      </div>
    </form>
  );
}

export function EditProjectForm({
  project,
}: {
  project: {
    id: string;
    name: string;
    repoFullName: string | null;
    jiraProjectKey: string | null;
    figmaFileKey?: string | null;
    figmaPrototypeUrl?: string | null;
  };
}) {
  const [state, action] = useFormState<ProjectFormState, FormData>(
    updateProject,
    undefined
  );

  return (
    <form action={action} className="stack" style={{ marginTop: 10 }}>
      <input type="hidden" name="projectId" value={project.id} />
      <ProjectFields project={project} compact />
      {state?.error && <p className="error-text">{state.error}</p>}
      {state?.saved && <p className="ok-text">Saved.</p>}
      <div>
        <SubmitButton label="Save project" pendingLabel="Saving…" />
      </div>
    </form>
  );
}
