import type { Mark, StudentAssignment, StudentScore } from "@autograder/shared";
import { useEffect, useState } from "react";
import { Alert } from "../Alert.tsx";
import { call } from "../api.ts";
import { Finished } from "./Finished.tsx";
import { afterReopen, encouragement, nextOpen, type Scores } from "./progress.ts";
import { useBoards } from "./useBoards.ts";
import { type Arrival, useScores } from "./useScores.ts";
import { Whiteboard } from "./Whiteboard.tsx";
import { isBlank, toPng } from "./whiteboard.ts";

type Problem = StudentAssignment["problems"][number];

/** A student working through an assignment: one problem and one whiteboard at a time. */
export function Work({ studentId }: { readonly studentId: string }) {
  const [assignment, setAssignment] = useState<StudentAssignment | "loading" | "refused">(
    "loading",
  );
  const { boards, setBoards, draw } = useBoards(studentId);
  let problems: readonly Problem[] = [];
  if (typeof assignment !== "string") problems = assignment.problems;
  // The problem the student chose. Until they choose, they are on their first open one,
  // so a reload part way through lands where they left off.
  const [chosen, setChosen] = useState<number>();
  const { scores, arrival, recordHandIn } = useScores(studentId, problems, reopen);

  function reopen(problemId: string) {
    const ids = problems.map((item) => item.id);
    const at = chosen ?? nextOpen(ids, scores, -1) ?? 0;
    const index = afterReopen(ids, scores, at, problemId);
    if (index !== undefined) setChosen(index);
  }
  const [askBlank, setAskBlank] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string>();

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
  }, [studentId, setBoards]);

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
    const receipt: StudentScore = {
      problemId: current.id,
      state: sent.success.state,
      score: null,
    };
    recordHandIn(receipt);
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
        <Alert message={failure} />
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
        Problem {arrival.problemNumber}. {encouragement(arrival.score, arrival.points)}
      </span>
    </output>
  );
}
