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
 * started. A student still waiting to be added is not in the class yet. Grades arrive at once
 * and the roster a little later, so a student with a grade counts as here either way.
 */
export function rowsOf(roster: Roster, grades: Grades): Roster {
  const graded = new Set([...grades.values()].map((grade) => String(grade.studentId)));
  const here = roster.filter((student) => student.status === "joined" || graded.has(student.id));
  const notYet = roster.filter((student) => student.status === "listed" && !graded.has(student.id));
  return [...here.map((student) => ({ ...student, status: "joined" as const })), ...notYet];
}
