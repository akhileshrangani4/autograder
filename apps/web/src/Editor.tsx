import {
  type AssignmentDraft,
  AssignmentId,
  MAX_CRITERIA,
  MAX_POINTS,
  MAX_PROBLEMS,
} from "@autograder/shared";
import { useEffect, useState } from "react";
import { call } from "./api.ts";
import {
  type CriterionRow,
  clampPoints,
  type EditorDraft,
  emptyCriterion,
  emptyDraft,
  emptyProblem,
  fromDraft,
  missing,
  type ProblemCard,
  toDraft,
  totalPoints,
  withWritten,
} from "./draft.ts";
import { editPath } from "./router.ts";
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
      <header className="editor-top">
        <p className="wordmark">Autograder</p>
        <KeepThisLink />
      </header>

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
          <Problem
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
          <SaveFailure message={failure} />
          <SaveStatus saved={saved} />
        </div>
        <button
          type="button"
          className="button primary"
          onClick={save}
          disabled={saved === "saving" || saved === "saved"}
        >
          Save
        </button>
      </footer>
    </main>
  );
}

function KeepThisLink() {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
  }
  let label = "Copy link";
  if (copied) label = "Copied";
  return (
    <p className="keep-link">
      This page's address is your key. Keep it to come back from any device.
      <button type="button" className="text-button" onClick={copy}>
        {label}
      </button>
    </p>
  );
}

function Problem(props: {
  readonly number: number;
  readonly problem: ProblemCard;
  readonly removable: boolean;
  readonly onChange: (patch: Partial<ProblemCard>) => void;
  readonly onRemove: () => void;
}) {
  const { problem, onChange } = props;

  function changeRow(key: string, patch: Partial<CriterionRow>) {
    const rubric = problem.rubric.map((row) => {
      if (row.key !== key) return row;
      return { ...row, ...patch };
    });
    onChange({ rubric });
  }

  return (
    <li className="problem">
      <span className="problem-number" aria-hidden="true">
        {props.number}
      </span>
      <div className="problem-body">
        <label className="field">
          <span>Problem {props.number}</span>
          <textarea
            rows={2}
            maxLength={2000}
            value={problem.prompt}
            placeholder="Solve for x: 3x + 5 = 20"
            onChange={(event) => onChange({ prompt: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Correct answer (students never see it)</span>
          <input
            type="text"
            maxLength={2000}
            value={problem.answer}
            placeholder="x = 5"
            onChange={(event) => onChange({ answer: event.target.value })}
          />
        </label>

        <div className="rubric">
          <div className="rubric-head">
            <span>Rubric: what the work should show</span>
            <span className="rubric-total">/ {totalPoints(problem)}</span>
          </div>
          {problem.rubric.map((row) => (
            <div className="rubric-row" key={row.key}>
              <input
                type="text"
                maxLength={300}
                value={row.description}
                placeholder="Subtracts 5 from both sides"
                aria-label="What the work should show"
                onChange={(event) => changeRow(row.key, { description: event.target.value })}
              />
              <input
                className="points"
                type="number"
                min={1}
                max={MAX_POINTS}
                value={row.points}
                aria-label="Points"
                onChange={(event) =>
                  changeRow(row.key, { points: clampPoints(event.target.valueAsNumber) })
                }
              />
              <button
                type="button"
                className="icon-button"
                aria-label="Remove this rubric line"
                disabled={problem.rubric.length === 1}
                onClick={() =>
                  onChange({ rubric: problem.rubric.filter((other) => other.key !== row.key) })
                }
              >
                ×
              </button>
            </div>
          ))}
          <div className="problem-actions">
            <button
              type="button"
              className="text-button"
              disabled={problem.rubric.length >= MAX_CRITERIA}
              onClick={() => onChange({ rubric: [...problem.rubric, emptyCriterion()] })}
            >
              + Add a rubric line
            </button>
            <RemoveProblem show={props.removable} onRemove={props.onRemove} />
          </div>
        </div>
      </div>
    </li>
  );
}

function RemoveProblem({ show, onRemove }: { show: boolean; onRemove: () => void }) {
  if (!show) return null;
  return (
    <button type="button" className="text-button quiet" onClick={onRemove}>
      Remove problem
    </button>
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

function SaveFailure({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p className="note bad" role="alert">
      {message}
    </p>
  );
}

function SaveStatus({ saved }: { saved: Saved }) {
  if (saved === "saved") return <p className="save-status good">Saved</p>;
  if (saved === "saving") return <p className="save-status">Saving…</p>;
  if (saved === "changed") return <p className="save-status">Changes not saved yet</p>;
  return <p className="save-status">Not saved yet</p>;
}
