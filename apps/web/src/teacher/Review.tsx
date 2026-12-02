import type { AssignmentId, GradeUpdate, Problem, SubmissionDetail } from "@autograder/shared";
import type { Effect } from "effect";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Client, call } from "../api.ts";

/** One student's work on one problem, where the teacher can look and put a grade right. */
export function Review(props: {
  readonly token: string;
  readonly id: AssignmentId;
  readonly grade: GradeUpdate;
  readonly problem: Problem;
  readonly number: number;
  readonly onClose: () => void;
}) {
  const { token, id, grade, problem } = props;
  const submissionId = grade.submissionId;
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<SubmissionDetail>();
  const [busy, setBusy] = useState(false);
  const [problemText, setProblemText] = useState<string>();
  const [confirmReset, setConfirmReset] = useState(false);
  const worth = problem.rubric.reduce((sum, criterion) => sum + criterion.points, 0);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // Read again whenever the report hears this submission has changed, so a grade that
  // arrives while the teacher is looking shows up here too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: state and score are the signal.
  useEffect(() => {
    let current = true;
    call(token, (client) => client.review.open({ params: { id, submissionId } })).then((found) => {
      if (!current) return;
      if (found._tag === "Success") setDetail(found.success);
      if (found._tag === "Failure") setProblemText("This work couldn't be opened. Try again.");
    });
    return () => {
      current = false;
    };
  }, [token, id, submissionId, grade.state, grade.score]);

  // The note is written the first time anyone opens this work, and kept after that.
  const [note, setNote] = useState<string>();
  useEffect(() => {
    let current = true;
    call(token, (client) => client.review.note({ params: { id, submissionId } })).then((found) => {
      if (current && found._tag === "Success") setNote(found.success.note);
    });
    return () => {
      current = false;
    };
  }, [token, id, submissionId]);

  async function change(act: (client: Client) => Effect.Effect<SubmissionDetail, unknown>) {
    setBusy(true);
    setProblemText(undefined);
    const changed = await call(token, act);
    setBusy(false);
    if (changed._tag === "Failure") {
      setProblemText("That didn't save. Check your connection and try again.");
      return;
    }
    setDetail(changed.success);
  }

  async function reset() {
    setBusy(true);
    const done = await call(token, (client) =>
      client.review.reset({ params: { id, submissionId } }),
    );
    setBusy(false);
    if (done._tag === "Failure") {
      setProblemText("That didn't work. Check your connection and try again.");
      return;
    }
    props.onClose();
  }

  return (
    <dialog ref={dialog} className="review-dialog" onClose={props.onClose}>
      <header className="review-head">
        <h2>
          <Name detail={detail} /> Problem {props.number}
        </h2>
        <button type="button" className="text-button quiet" onClick={props.onClose}>
          Close
        </button>
      </header>
      <p className="review-prompt">{problem.prompt}</p>
      <p className="hint">Correct answer: {problem.answer}</p>
      <div className="review-body">
        <div className="review-left">
          <Work detail={detail} />
          <Note note={note} />
        </div>
        <div className="review-side">
          <Status detail={detail} />
          <Rubric problem={problem} detail={detail} />
          <ScoreForm
            key={`${detail?.score}`}
            score={detail?.score ?? null}
            worth={worth}
            busy={busy || detail === undefined}
            onSave={(score) =>
              change((client) =>
                client.review.score({ params: { id, submissionId }, payload: { score } }),
              )
            }
          />
          <Failure message={problemText} />
          <div className="review-actions">
            <button
              type="button"
              className="text-button"
              disabled={busy || detail === undefined || detail.png === null}
              onClick={() =>
                change((client) => client.review.regrade({ params: { id, submissionId } }))
              }
            >
              Grade it again
            </button>
            <ResetButton
              confirming={confirmReset}
              busy={busy}
              onAsk={() => setConfirmReset(true)}
              onCancel={() => setConfirmReset(false)}
              onReset={reset}
            />
          </div>
        </div>
      </div>
    </dialog>
  );
}

function Name({ detail }: { detail: SubmissionDetail | undefined }) {
  if (detail === undefined) return null;
  return <>{detail.studentName} · </>;
}

function Work({ detail }: { detail: SubmissionDetail | undefined }) {
  if (detail === undefined) return <div className="review-work">Opening…</div>;
  if (detail.png === null) return <div className="review-work">Handed in blank.</div>;
  return (
    <img
      className="review-work"
      src={`data:image/png;base64,${detail.png}`}
      alt={`${detail.studentName}'s whiteboard`}
    />
  );
}

/** What the student wrote, in a sentence. Missing if it could not be written. */
function Note({ note }: { note: string | undefined }) {
  if (note === undefined) return null;
  return <p className="review-note">{note}</p>;
}

/** One line on where this grade came from, when that is worth knowing. */
function Status({ detail }: { detail: SubmissionDetail | undefined }) {
  if (detail === undefined) return null;
  if (detail.overridden) return <p className="review-status">You set this score.</p>;
  if (detail.state === "failed") {
    return (
      <p className="review-status bad">
        This one couldn't be graded. Score it yourself, or grade it again.
      </p>
    );
  }
  if (detail.state !== "graded") return <p className="review-status">Being graded…</p>;
  if (detail.needsReview) {
    return <p className="review-status check">This one was close. Worth a look.</p>;
  }
  return null;
}

function Rubric(props: {
  readonly problem: Problem;
  readonly detail: SubmissionDetail | undefined;
}) {
  const met = new Map(props.detail?.criteria?.map((criterion) => [criterion.id, criterion.met]));
  return (
    <ul className="review-rubric">
      {props.problem.rubric.map((criterion) => (
        <li key={criterion.id} className={metClass(met.get(criterion.id))}>
          <span className="met-mark">{metWord(met.get(criterion.id))}</span>
          <span>{criterion.description}</span>
          <span className="rubric-points">{criterion.points}</span>
        </li>
      ))}
    </ul>
  );
}

function metWord(met: boolean | undefined): string {
  if (met === undefined) return "";
  if (met) return "Yes";
  return "No";
}

function metClass(met: boolean | undefined): string {
  if (met === undefined) return "";
  if (met) return "met";
  return "missed";
}

function ScoreForm(props: {
  readonly score: number | null;
  readonly worth: number;
  readonly busy: boolean;
  readonly onSave: (score: number) => void;
}) {
  const [typed, setTyped] = useState(`${props.score ?? ""}`);
  const score = Number(typed);
  const valid = typed !== "" && Number.isInteger(score) && score >= 0 && score <= props.worth;

  function save(event: FormEvent) {
    event.preventDefault();
    if (valid) props.onSave(score);
  }

  return (
    <form className="score-form" onSubmit={save}>
      <label>
        <span>Score</span>
        <input
          className="points"
          type="number"
          min={0}
          max={props.worth}
          step={1}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <span className="score-worth">/ {props.worth}</span>
      <button
        type="submit"
        className="button primary"
        disabled={props.busy || !valid || score === props.score}
      >
        Save score
      </button>
    </form>
  );
}

function ResetButton(props: {
  readonly confirming: boolean;
  readonly busy: boolean;
  readonly onAsk: () => void;
  readonly onCancel: () => void;
  readonly onReset: () => void;
}) {
  if (!props.confirming) {
    return (
      <button type="button" className="text-button" onClick={props.onAsk} disabled={props.busy}>
        Let them try again
      </button>
    );
  }
  return (
    <span className="reset-confirm" role="alert">
      This removes their attempt and score.
      <button type="button" className="text-button" onClick={props.onReset} disabled={props.busy}>
        Yes, reset it
      </button>
      <button type="button" className="text-button quiet" onClick={props.onCancel}>
        Keep it
      </button>
    </span>
  );
}

function Failure({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p className="note bad" role="alert">
      {message}
    </p>
  );
}
