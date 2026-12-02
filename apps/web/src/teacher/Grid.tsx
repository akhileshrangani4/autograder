import type { GradeUpdate, Roster } from "@autograder/shared";
import { averageOf, cellKey, type Grades, studentTotal, toneOf } from "./report.ts";

type Column = { readonly id: string; readonly prompt: string; readonly points: number };

/** The report's table: one row for each student and one column for each problem. */
export function Grid(props: {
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
