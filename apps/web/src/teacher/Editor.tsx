import { type AssignmentDraft, AssignmentId, MAX_PROBLEMS } from "@autograder/shared";
import { useEffect, useState } from "react";
import { Alert } from "../Alert.tsx";
import { call } from "../api.ts";
import { editPath, sharePath } from "../router.ts";
import {
  type EditorDraft,
  emptyDraft,
  emptyProblem,
  fromDraft,
  missing,
  type ProblemCard,
  toDraft,
  withWritten,
} from "./draft.ts";
import { ProblemEditor } from "./ProblemEditor.tsx";
import { TopBar } from "./TopBar.tsx";
import { WriteWithAi } from "./WriteWithAi.tsx";

type Loaded = "loading" | "ready" | "gone";
type Saved = "never" | "changed" | "saving" | "saved";

const SAVE_FAILURES: Record<string, string> = {
  AssignmentLocked: "Students have started this assignment, so its problems can no longer change.",
  AssignmentNotFound: "This assignment isn't here anymore.",
  Unauthorized: "This link doesn't open a teacher page. Check that you copied all of it.",
};

/** Where a teacher writes an assignment: a title, then problems with answers and rubrics. */
export function Editor(props: { readonly token: string; readonly id: string | undefined }) {
  const { token, id } = props;
  const [draft, setDraft] = useState<EditorDraft>(emptyDraft);
  const [loaded, setLoaded] = useState<Loaded>("loading");
  const [saved, setSaved] = useState<Saved>("never");
  const [gaps, setGaps] = useState<readonly string[]>([]);
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    if (id === undefined) {
      setLoaded("ready");
      return;
    }
    let current = true;
    call(token, (client) => client.assignments.get({ params: { id: AssignmentId.make(id) } })).then(
      (found) => {
        if (!current) return;
        if (found._tag === "Failure") {
          setLoaded("gone");
          return;
        }
        setDraft(fromDraft(found.success));
        setSaved("saved");
        setLoaded("ready");
      },
    );
    return () => {
      current = false;
    };
  }, [token, id]);

  function change(next: EditorDraft) {
    setDraft(next);
    setSaved("changed");
    setFailure(undefined);
    if (gaps.length > 0) setGaps(missing(next));
  }

  function changeProblem(key: string, patch: Partial<ProblemCard>) {
    const problems = draft.problems.map((problem) => {
      if (problem.key !== key) return problem;
      return { ...problem, ...patch };
    });
    change({ ...draft, problems });
  }

  async function save() {
    const stillMissing = missing(draft);
    setGaps(stillMissing);
    if (stillMissing.length > 0) return;
    setSaved("saving");
    const payload: AssignmentDraft = toDraft(draft);
    const result = await call(token, (client) => {
      if (id === undefined) return client.assignments.create({ payload });
      return client.assignments.replace({ params: { id: AssignmentId.make(id) }, payload });
    });
    if (result._tag === "Failure") {
      setSaved("changed");
      setFailure(SAVE_FAILURES[result.failure._tag] ?? "That didn't save. Try again.");
      return;
    }
    setSaved("saved");
    // A new assignment now has an address of its own, which reopens it from the server.
    if (id === undefined) window.location.hash = editPath(token, result.success.id);
  }

  if (loaded === "loading") return <p className="page-note">Opening your assignment…</p>;
  if (loaded === "gone") {
    return (
      <p className="page-note">
        This assignment can't be opened with this link. Check that you copied all of it.
      </p>
    );
  }

  const full = draft.problems.length >= MAX_PROBLEMS;
  return (
    <main className="editor">
      <TopBar token={token} />

      <input
        className="title-input"
        type="text"
        maxLength={120}
        value={draft.title}
        placeholder="Name this assignment"
        aria-label="Assignment title"
        onChange={(event) => change({ ...draft, title: event.target.value })}
      />

      <WriteWithAi token={token} onWritten={(written) => change(withWritten(draft, written))} />

      <ol className="problems">
        {draft.problems.map((problem, index) => (
          <ProblemEditor
            key={problem.key}
            number={index + 1}
            problem={problem}
            removable={draft.problems.length > 1}
            onChange={(patch) => changeProblem(problem.key, patch)}
            onRemove={() =>
              change({
                ...draft,
                problems: draft.problems.filter((other) => other.key !== problem.key),
              })
            }
          />
        ))}
      </ol>

      <button
        type="button"
        className="add-problem"
        disabled={full}
        onClick={() => change({ ...draft, problems: [...draft.problems, emptyProblem()] })}
      >
        <AddProblemLabel full={full} />
      </button>

      <footer className="save-bar">
        <div className="save-notes">
          <Gaps gaps={gaps} />
          <Alert message={failure} />
          <SaveStatus saved={saved} />
        </div>
        <button
          type="button"
          className="button"
          onClick={save}
          disabled={saved === "saving" || saved === "saved"}
        >
          Save
        </button>
        <ShareLink token={token} id={id} saved={saved} />
      </footer>
    </main>
  );
}

/** Sharing is offered once everything on the page is saved. */
function ShareLink(props: {
  readonly token: string;
  readonly id: string | undefined;
  readonly saved: Saved;
}) {
  if (props.id === undefined || props.saved !== "saved") return null;
  return (
    <a className="button primary" href={sharePath(props.token, props.id)}>
      Share with students
    </a>
  );
}

function AddProblemLabel({ full }: { full: boolean }) {
  if (full) return `An assignment holds ${MAX_PROBLEMS} problems at most`;
  return "+ Add a problem";
}

function Gaps({ gaps }: { gaps: readonly string[] }) {
  if (gaps.length === 0) return null;
  return (
    <ul className="note bad gaps" role="alert">
      {gaps.map((gap) => (
        <li key={gap}>{gap}</li>
      ))}
    </ul>
  );
}

function SaveStatus({ saved }: { saved: Saved }) {
  if (saved === "saved") return <p className="save-status good">Saved</p>;
  if (saved === "saving") return <p className="save-status">Saving…</p>;
  if (saved === "changed") return <p className="save-status">Changes not saved yet</p>;
  return <p className="save-status">Not saved yet</p>;
}
