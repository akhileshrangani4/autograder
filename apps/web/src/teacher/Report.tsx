import {
  type Assignment,
  AssignmentId,
  type GradeUpdate,
  type Insights,
  type Roster,
} from "@autograder/shared";
import { useEffect, useState } from "react";
import { call, follow } from "../api.ts";
import { editPath, sharePath } from "../router.ts";
import { Footer, GOBLINS_URL } from "./Footer.tsx";
import { Review } from "./Review.tsx";
import {
  averageOf,
  cellKey,
  type Grades,
  needAttention,
  rowsOf,
  studentTotal,
  toneOf,
} from "./report.ts";
import { TopBar } from "./TopBar.tsx";

const LOOK_EVERY_MS = 3000;
const INSIGHTS_AFTER_MS = 1000;

type Column = { readonly id: string; readonly prompt: string; readonly points: number };

/** The teacher's report: every student and every problem, filling in as the class works. */
export function Report(props: { readonly token: string; readonly id: string }) {
  const { token } = props;
  const id = AssignmentId.make(props.id);
  const [assignment, setAssignment] = useState<Assignment | "loading" | "gone">("loading");
  const [roster, setRoster] = useState<Roster>([]);
  const [grades, setGrades] = useState<Grades>(new Map());
  // The cell whose work is open. When its attempt is reset the grade goes, and so does this.
  const [opened, setOpened] = useState<string>();

  useEffect(() => {
    let current = true;
    call(token, (client) => client.assignments.get({ params: { id } })).then((found) => {
      if (!current) return;
      if (found._tag === "Failure") {
        setAssignment("gone");
        return;
      }
      setAssignment(found.success);
    });
    return () => {
      current = false;
    };
  }, [token, id]);

  // Students keep joining after the report is open, so the list of them is kept fresh.
  useEffect(() => {
    let current = true;
    async function look() {
      const found = await call(token, (client) => client.assignments.roster({ params: { id } }));
      if (current && found._tag === "Success") setRoster(found.success);
    }
    look();
    const timer = setInterval(look, LOOK_EVERY_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [token, id]);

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
    points: problem.rubric.reduce((sum, criterion) => sum + criterion.points, 0),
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

function Grid(props: {
  readonly published: boolean;
  readonly rows: Roster;
  readonly columns: readonly Column[];
  readonly grades: Grades;
  readonly onOpen: (key: string) => void;
}) {
  const { rows, columns, grades } = props;
  if (!props.published) {
    return (
      <p className="empty">Share this assignment first. Scores show up here as students work.</p>
    );
  }
  if (rows.length === 0) {
    return <p className="empty">Nobody has joined yet. Scores show up here as students work.</p>;
  }
  return (
    <div className="grid-scroll">
      <table className="grid">
        <thead>
          <tr>
            <th scope="col" className="grid-name">
              Student
            </th>
            {columns.map((column, index) => (
              <th scope="col" key={column.id} title={column.prompt}>
                {index + 1}
                <span className="grid-points">out of {column.points}</span>
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((student) => (
            <tr key={student.id} className={student.status}>
              <th scope="row" className="grid-name">
                {student.name}
                <NotStarted show={student.status === "listed"} />
              </th>
              {columns.map((column, index) => (
                <Cell
                  key={column.id}
                  grade={grades.get(cellKey(student.id, column.id))}
                  points={column.points}
                  label={`${student.name}, problem ${index + 1}`}
                  onOpen={() => props.onOpen(cellKey(student.id, column.id))}
                />
              ))}
              <Total total={studentTotal(student.id, columns, grades)} />
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="grid-name">
              Class average
            </th>
            {columns.map((column) => (
              <Average key={column.id} average={averageOf(column.id, grades)} />
            ))}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Average({ average }: { average: number | undefined }) {
  if (average === undefined) return <td />;
  return <td className="cell">{average.toFixed(1)}</td>;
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

function NotStarted({ show }: { show: boolean }) {
  if (!show) return null;
  return <span className="grid-points">Not started</span>;
}

/** A cell with work in it opens that work. */
function Cell(props: {
  readonly grade: GradeUpdate | undefined;
  readonly points: number;
  readonly label: string;
  readonly onOpen: () => void;
}) {
  const { grade, points } = props;
  const tone = toneOf(grade, points);
  if (tone === "empty") return <td className="cell empty" />;
  return (
    <td className={`cell ${tone}`}>
      <button type="button" className="cell-open" aria-label={props.label} onClick={props.onOpen}>
        <CellText tone={tone} score={grade?.score ?? null} points={points} />
        <CheckMark show={grade?.needsReview === true} />
      </button>
    </td>
  );
}

function CellText(props: {
  readonly tone: string;
  readonly score: number | null;
  readonly points: number;
}) {
  if (props.tone === "grading") return <>Grading…</>;
  if (props.tone === "failed") return <>Couldn't grade</>;
  return (
    <>
      {props.score} / {props.points}
    </>
  );
}

/** The model was unsure about this one, so the teacher should look. */
function CheckMark({ show }: { show: boolean }) {
  if (!show) return null;
  return <span className="review">Check</span>;
}

function Total({ total }: { total: { readonly earned: number; readonly outOf: number } }) {
  if (total.outOf === 0) return <td className="cell empty" />;
  return (
    <td className="cell total-cell">
      {total.earned} / {total.outOf}
    </td>
  );
}
