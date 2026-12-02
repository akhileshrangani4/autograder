import {
  type Assignment,
  AssignmentId,
  type GradeUpdate,
  type Insights,
  pointsOf,
} from "@autograder/shared";
import { useEffect, useState } from "react";
import { call, follow } from "../api.ts";
import { editPath, sharePath } from "../router.ts";
import { Footer, GOBLINS_URL } from "./Footer.tsx";
import { Grid } from "./Grid.tsx";
import { useAssignment, useRoster } from "./loading.ts";
import { Review } from "./Review.tsx";
import { cellKey, type Grades, needAttention, rowsOf } from "./report.ts";
import { TopBar } from "./TopBar.tsx";

const INSIGHTS_AFTER_MS = 1000;

/** The teacher's report: every student and every problem, filling in as the class works. */
export function Report(props: { readonly token: string; readonly id: string }) {
  const { token } = props;
  const id = AssignmentId.make(props.id);
  const [assignment] = useAssignment(token, id);
  const [roster] = useRoster(token, id);
  const [grades, setGrades] = useState<Grades>(new Map());
  // The cell whose work is open. When its attempt is reset the grade goes, and so does this.
  const [opened, setOpened] = useState<string>();

  useEffect(() => {
    function onGrade(grade: GradeUpdate) {
      setGrades((before) => {
        const next = new Map(before);
        const key = cellKey(grade.studentId, grade.problemId);
        // A cleared attempt leaves the cell empty again.
        if (grade.state === "reset") next.delete(key);
        if (grade.state !== "reset") next.set(key, grade);
        return next;
      });
    }
    return follow(token, (client) => client.assignments.grades({ params: { id } }), onGrade);
  }, [token, id]);

  // Where the class got stuck is worked out on the server. It is read again a moment after
  // the grades stop changing, not once for every grade.
  const [insights, setInsights] = useState<Insights>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change in the grades is the signal.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = await call(token, (client) => client.assignments.insights({ params: { id } }));
      if (current && found._tag === "Success") setInsights(found.success);
    }, INSIGHTS_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [token, id, grades]);

  if (assignment === "loading") return <p className="page-note">Opening the report…</p>;
  if (assignment === "gone") {
    return (
      <p className="page-note">
        This report can't be opened with this link. Check that you copied all of it.
      </p>
    );
  }

  const columns = assignment.problems.map((problem) => ({
    id: problem.id,
    prompt: problem.prompt,
    points: pointsOf(problem.rubric),
  }));
  const rows = rowsOf(roster, grades);

  return (
    <main className="page wide">
      <TopBar token={token} />
      <p className="crumb">
        <a href={editPath(token, id)}>{assignment.title}</a>
      </p>
      <div className="home-head">
        <h1>Report</h1>
        <a className="button" href={sharePath(token, id)}>
          Show the join code
        </a>
      </div>
      <Grid
        published={assignment.joinCode !== null}
        rows={rows}
        columns={columns}
        grades={grades}
        onOpen={setOpened}
      />
      <Stuck problems={assignment.problems} insights={insights} />
      <Attention students={needAttention(rows, columns, grades)} />
      <Footer />
      <Opened
        token={token}
        id={id}
        grade={grades.get(opened ?? "")}
        problems={assignment.problems}
        onClose={() => setOpened(undefined)}
      />
    </main>
  );
}

function Opened(props: {
  readonly token: string;
  readonly id: AssignmentId;
  readonly grade: GradeUpdate | undefined;
  readonly problems: Assignment["problems"];
  readonly onClose: () => void;
}) {
  const { grade } = props;
  if (grade === undefined) return null;
  const index = props.problems.findIndex((problem) => problem.id === grade.problemId);
  const problem = props.problems[index];
  if (problem === undefined) return null;
  return (
    <Review
      key={grade.submissionId}
      token={props.token}
      id={props.id}
      grade={grade}
      problem={problem}
      number={index + 1}
      onClose={props.onClose}
    />
  );
}

/** The step most of the class missed on each problem, and where to send them for help. */
function Stuck(props: { readonly problems: Assignment["problems"]; readonly insights: Insights }) {
  if (props.insights.length === 0) return null;
  return (
    <section className="report-section">
      <h2>Where the class got stuck</h2>
      <ul className="stuck">
        {props.insights.map((insight) => (
          <StuckOn key={insight.problemId} problems={props.problems} insight={insight} />
        ))}
      </ul>
    </section>
  );
}

function StuckOn(props: {
  readonly problems: Assignment["problems"];
  readonly insight: Insights[number];
}) {
  const { insight } = props;
  const index = props.problems.findIndex((problem) => problem.id === insight.problemId);
  const step = props.problems[index]?.rubric.find((item) => item.id === insight.criterionId);
  if (step === undefined) return null;
  return (
    <li>
      <span className="stuck-number">{index + 1}</span>
      <p>
        <strong>{step.description}</strong>
        <span className="stuck-count">
          {insight.missed} of {students(insight.graded)} missed this step.{" "}
          <a href={GOBLINS_URL} target="_blank" rel="noreferrer">
            Goblins can tutor them on it.
          </a>
        </span>
      </p>
    </li>
  );
}

function students(count: number): string {
  if (count === 1) return "1 student";
  return `${count} students`;
}

function Attention(props: { readonly students: ReturnType<typeof needAttention> }) {
  if (props.students.length === 0) return null;
  return (
    <section className="report-section">
      <h2>Students to check in with</h2>
      <ul className="attention">
        {props.students.map((student) => (
          <li key={student.id}>
            {student.name}
            <span>
              {student.earned} / {student.outOf}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
