import type { Mark, StudentAssignment, StudentScore } from "@autograder/shared";
import { useEffect, useRef, useState } from "react";
import { call, follow } from "../api.ts";
import { encouragement, nextOpen, type Scores, total } from "./progress.ts";
import { Whiteboard } from "./Whiteboard.tsx";
import { isBlank, toPng } from "./whiteboard.ts";

type Problem = StudentAssignment["problems"][number];
const SAVE_AFTER_MS = 600;

type Arrival = { readonly number: number; readonly score: number; readonly points: number };

/** A student working through an assignment: one problem and one whiteboard at a time. */
export function Work({ studentId }: { readonly studentId: string }) {
  const [assignment, setAssignment] = useState<StudentAssignment | "loading" | "refused">(
    "loading",
  );
  const [scores, setScores] = useState<Scores>(new Map());
  // The problem the student chose. Until they choose, they are on their first open one,
  // so a reload part way through lands where they left off.
  const [chosen, setChosen] = useState<number>();
  const [boards, setBoards] = useState<ReadonlyMap<string, readonly Mark[]>>(new Map());
  const [askBlank, setAskBlank] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [arrival, setArrival] = useState<Arrival>();
  // Problems handed in on this visit. Only their scores are announced when they arrive.
  const handedIn = useRef(new Set<string>());

  useEffect(() => {
    let current = true;
    // The saved whiteboards are fetched with the assignment, so a student never starts
    // drawing on a board that is about to be replaced by the one they left.
    Promise.all([
      call(studentId, (client) => client.student.assignment()),
      call(studentId, (client) => client.student.drafts()),
    ]).then(([found, saved]) => {
      if (!current) return;
      if (found._tag === "Failure" || saved._tag === "Failure") {
        setAssignment("refused");
        return;
      }
      setBoards(new Map(saved.success.map((draft) => [draft.problemId, draft.marks])));
      setAssignment(found.success);
    });
    return () => {
      current = false;
    };
  }, [studentId]);

  // The whiteboard is saved a moment after each change, and at once when the page is hidden
  // or closed, so the work is still there after a reload, or on another device.
  const unsaved = useRef(new Map<string, readonly Mark[]>());
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useRef((leaving: boolean) => {
    for (const [problemId, marks] of unsaved.current) {
      call(
        studentId,
        (client) => client.student.saveDraft({ params: { problemId }, payload: { marks } }),
        leaving,
      );
    }
    unsaved.current.clear();
  });
  function draw(problemId: string, marks: readonly Mark[]) {
    setBoards((before) => new Map(before).set(problemId, marks));
    unsaved.current.set(problemId, marks);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save.current(false), SAVE_AFTER_MS);
  }
  useEffect(() => {
    const saveNow = save.current;
    const onLeave = () => saveNow(true);
    const onHide = () => {
      if (document.visibilityState === "hidden") saveNow(true);
    };
    window.addEventListener("pagehide", onLeave);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      document.removeEventListener("visibilitychange", onHide);
      saveNow(true);
    };
  }, []);

  const problems = useRef<readonly Problem[]>([]);
  if (typeof assignment !== "string") problems.current = assignment.problems;

  useEffect(() => {
    function onScore(score: StudentScore) {
      if (score.state === "reset") {
        // The teacher cleared this attempt. The whiteboard opens again with the saved work.
        setScores((before) => {
          const next = new Map(before);
          next.delete(score.problemId);
          return next;
        });
        setArrival(undefined);
        return;
      }
      setScores((before) => new Map(before).set(score.problemId, score));
      if (score.state !== "graded" || score.score === null) return;
      if (!handedIn.current.delete(score.problemId)) return;
      const index = problems.current.findIndex((problem) => problem.id === score.problemId);
      const problem = problems.current[index];
      if (problem === undefined) return;
      setArrival({ number: index + 1, score: score.score, points: problem.points });
    }
    return follow(studentId, (client) => client.student.scores(), onScore);
  }, [studentId]);

  useEffect(() => {
    if (arrival === undefined) return;
    const timer = setTimeout(() => setArrival(undefined), 5000);
    return () => clearTimeout(timer);
  }, [arrival]);

  if (assignment === "loading") return <p className="page-note">Opening your work…</p>;
  if (assignment === "refused") {
    return (
      <p className="page-note">
        This link doesn't open anyone's work. Ask your teacher for the code and join again.
      </p>
    );
  }

  const ids = assignment.problems.map((item) => item.id);
  const at = chosen ?? nextOpen(ids, scores, -1) ?? 0;
  const problem = assignment.problems[at];
  const allIn = ids.every((id) => scores.has(id));
  if (problem === undefined || allIn) {
    return (
      <>
        <Finished assignment={assignment} scores={scores} />
        <ScoreSheet arrival={arrival} />
      </>
    );
  }
  const marks = boards.get(problem.id) ?? [];
  const mine = scores.get(problem.id);

  function go(index: number) {
    setChosen(index);
    setAskBlank(false);
    setFailure(undefined);
  }

  async function handIn(current: Problem, blank: boolean) {
    setAskBlank(false);
    let payload: { blank: true } | { blank: false; png: string } = { blank: true };
    if (!blank) {
      const png = toPng(marks);
      if (png === undefined) {
        setFailure("Your work couldn't be sent. Try clearing some of it.");
        return;
      }
      payload = { blank: false, png };
    }
    setSending(true);
    setFailure(undefined);
    const sent = await call(studentId, (client) =>
      client.student.submit({ params: { problemId: current.id }, payload }),
    );
    setSending(false);
    if (sent._tag === "Failure") {
      setFailure("That didn't send. Check your connection and press Submit again.");
      return;
    }
    handedIn.current.add(current.id);
    const receipt: StudentScore = {
      problemId: current.id,
      state: sent.success.state,
      score: null,
    };
    // The live connection may already have brought the score. Never overwrite it with less.
    setScores((before) => {
      if (before.has(current.id)) return before;
      return new Map(before).set(current.id, receipt);
    });
    const open = nextOpen(ids, new Map(scores).set(current.id, receipt), at);
    if (open !== undefined) go(open);
  }

  function submit(current: Problem) {
    if (isBlank(marks)) {
      setAskBlank(true);
      return;
    }
    handIn(current, false);
  }

  return (
    <main className="work">
      <header className="work-top">
        <p className="work-who">
          {assignment.studentName} · {assignment.title}
        </p>
        <Steps problems={assignment.problems} scores={scores} at={at} onGo={go} />
      </header>
      <p className="prompt">
        <span className="prompt-number">{at + 1}</span>
        {problem.prompt}
      </p>
      <Desk
        key={problem.id}
        score={mine}
        problem={problem}
        marks={marks}
        onMarks={(next) => draw(problem.id, next)}
      />
      <footer className="work-foot">
        <Failure message={failure} />
        <SubmitArea
          handedIn={mine !== undefined}
          askBlank={askBlank}
          sending={sending}
          onSubmit={() => submit(problem)}
          onBlank={() => handIn(problem, true)}
          onCancel={() => setAskBlank(false)}
        />
      </footer>
      <ScoreSheet arrival={arrival} />
    </main>
  );
}

/** One numbered step per problem. A student can skip ahead and come back. */
function Steps(props: {
  readonly problems: readonly Problem[];
  readonly scores: Scores;
  readonly at: number;
  readonly onGo: (index: number) => void;
}) {
  return (
    <nav className="steps" aria-label="Problems">
      {props.problems.map((problem, index) => (
        <button
          key={problem.id}
          type="button"
          className={`step ${stepState(props.scores.get(problem.id))}`}
          aria-current={index === props.at}
          onClick={() => props.onGo(index)}
        >
          {index + 1}
        </button>
      ))}
    </nav>
  );
}

function stepState(score: StudentScore | undefined): string {
  if (score === undefined) return "open";
  if (score.state === "graded") return "scored";
  if (score.state === "failed") return "teacher";
  return "sent";
}

/** The whiteboard, or what became of the work once it is handed in. One try per problem. */
function Desk(props: {
  readonly score: StudentScore | undefined;
  readonly problem: Problem;
  readonly marks: readonly Mark[];
  readonly onMarks: (marks: readonly Mark[]) => void;
}) {
  if (props.score === undefined) return <Whiteboard marks={props.marks} onChange={props.onMarks} />;
  return (
    <div className="handed-in">
      <Outcome score={props.score} points={props.problem.points} />
    </div>
  );
}

function Outcome({ score, points }: { score: StudentScore; points: number }) {
  if (score.state === "failed") {
    return <p className="outcome-line">Your teacher will grade this one.</p>;
  }
  if (score.state !== "graded" || score.score === null) {
    return <p className="outcome-line waiting-score">Handed in. Your score is on its way.</p>;
  }
  return (
    <>
      <p className="outcome-score">
        <strong>{score.score}</strong> / {points}
      </p>
      <p className="outcome-line">{encouragement(score.score, points)}</p>
    </>
  );
}

function SubmitArea(props: {
  readonly handedIn: boolean;
  readonly askBlank: boolean;
  readonly sending: boolean;
  readonly onSubmit: () => void;
  readonly onBlank: () => void;
  readonly onCancel: () => void;
}) {
  if (props.handedIn) return null;
  if (props.askBlank) {
    return (
      <div className="ask-blank" role="alert">
        <p>Your whiteboard is empty. Hand it in blank? A blank answer scores 0.</p>
        <button type="button" className="button" onClick={props.onCancel}>
          Keep working
        </button>
        <button type="button" className="button" onClick={props.onBlank}>
          Hand in blank
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      className="button primary large submit"
      onClick={props.onSubmit}
      disabled={props.sending}
    >
      Submit
    </button>
  );
}

/** A score that has just arrived, shown over whatever the student is doing now. */
function ScoreSheet({ arrival }: { arrival: Arrival | undefined }) {
  if (arrival === undefined) return null;
  return (
    <output className="score-sheet">
      <span className="score-sheet-score">
        {arrival.score} / {arrival.points}
      </span>
      <span>
        Problem {arrival.number}. {encouragement(arrival.score, arrival.points)}
      </span>
    </output>
  );
}

function Finished(props: { readonly assignment: StudentAssignment; readonly scores: Scores }) {
  const { assignment, scores } = props;
  const sum = total(assignment.problems, scores);
  return (
    <main className="finished">
      <p className="work-who">
        {assignment.studentName} · {assignment.title}
      </p>
      <h1>All handed in. Nice work.</h1>
      <Total earned={sum.earned} outOf={sum.outOf} pending={sum.pending} />
      <ol className="results">
        {assignment.problems.map((problem, index) => (
          <li key={problem.id}>
            <span className="results-number">{index + 1}</span>
            <Result score={scores.get(problem.id)} points={problem.points} />
          </li>
        ))}
      </ol>
    </main>
  );
}

function Total(props: {
  readonly earned: number;
  readonly outOf: number;
  readonly pending: number;
}) {
  if (props.pending > 0)
    return <p className="total waiting-score">Your scores are on their way.</p>;
  return (
    <p className="total">
      <strong>{props.earned}</strong> / {props.outOf}
    </p>
  );
}

function Result({ score, points }: { score: StudentScore | undefined; points: number }) {
  if (score?.state === "failed") return <span>Your teacher will grade this one.</span>;
  if (score?.state !== "graded" || score.score === null) {
    return <span className="waiting-score">On its way</span>;
  }
  return (
    <span className="results-score">
      {score.score} / {points}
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
