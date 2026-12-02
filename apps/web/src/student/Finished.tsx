import type { StudentAssignment, StudentScore } from "@autograder/shared";
import { type Scores, total } from "./progress.ts";

/** What a student sees once every problem is handed in: each score, and the total. */
export function Finished(props: {
  readonly assignment: StudentAssignment;
  readonly scores: Scores;
}) {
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
