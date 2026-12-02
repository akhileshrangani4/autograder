import type { GradeUpdate, Roster } from "@autograder/shared";

// What the teacher's report shows, worked out from the roster and the grades. Pure.

export type Grades = ReadonlyMap<string, GradeUpdate>;

export function cellKey(studentId: string, problemId: string): string {
  return `${studentId}:${problemId}`;
}

/** How one cell of the grid looks. */
export type Tone = "empty" | "grading" | "failed" | "full" | "part" | "zero";

export function toneOf(grade: GradeUpdate | undefined, points: number): Tone {
  if (grade === undefined) return "empty";
  if (grade.state === "failed") return "failed";
  if (grade.state !== "graded" || grade.score === null) return "grading";
  if (grade.score >= points) return "full";
  if (grade.score > 0) return "part";
  return "zero";
}

/** A student's points so far, over the problems that have been graded. */
export function studentTotal(
  studentId: string,
  problems: readonly { readonly id: string; readonly points: number }[],
  grades: Grades,
): { readonly earned: number; readonly outOf: number } {
  let earned = 0;
  let outOf = 0;
  for (const problem of problems) {
    const grade = grades.get(cellKey(studentId, problem.id));
    if (grade?.state === "graded" && grade.score !== null) {
      earned += grade.score;
      outOf += problem.points;
    }
  }
  return { earned, outOf };
}

/**
 * The rows of the grid: students who are here, then those on the class list who have not
 * started. A student still waiting to be added is not in the class yet. Grades and the
 * roster arrive on separate connections, so a student with a grade counts as here either way.
 */
export function rowsOf(roster: Roster, grades: Grades): Roster {
  const graded = new Set([...grades.values()].map((grade) => String(grade.studentId)));
  const here = roster.filter((student) => student.status === "joined" || graded.has(student.id));
  const notYet = roster.filter((student) => student.status === "listed" && !graded.has(student.id));
  return [...here.map((student) => ({ ...student, status: "joined" as const })), ...notYet];
}

/** The class's mean score on one problem, over the work graded so far. */
export function averageOf(problemId: string, grades: Grades): number | undefined {
  const scores: number[] = [];
  for (const grade of grades.values()) {
    if (grade.problemId === problemId && grade.state === "graded" && grade.score !== null) {
      scores.push(grade.score);
    }
  }
  if (scores.length === 0) return undefined;
  return scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

const ATTENTION_LIMIT = 5;

/**
 * Students who have earned less than half of the points graded so far, lowest first. A short
 * list for the teacher to walk over to, not a ranking of the class.
 */
export function needAttention(
  rows: Roster,
  problems: readonly { readonly id: string; readonly points: number }[],
  grades: Grades,
): readonly {
  readonly id: string;
  readonly name: string;
  readonly earned: number;
  readonly outOf: number;
}[] {
  const behind = [];
  for (const student of rows) {
    const total = studentTotal(student.id, problems, grades);
    if (total.outOf > 0 && total.earned * 2 < total.outOf) {
      behind.push({ id: student.id, name: student.name, ...total });
    }
  }
  behind.sort((a, b) => a.earned / a.outOf - b.earned / b.outOf);
  return behind.slice(0, ATTENTION_LIMIT);
}
