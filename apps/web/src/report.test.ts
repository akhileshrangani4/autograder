import { expect, test } from "bun:test";
import { type GradeUpdate, type Roster, StudentId } from "@autograder/shared";
import { cellKey, rowsOf, studentTotal, toneOf } from "./report.ts";

const maya = StudentId.make("00000000-0000-4000-8000-000000000001");

function grade(problemId: string, state: GradeUpdate["state"], score: number | null): GradeUpdate {
  return { submissionId: "s", studentId: maya, problemId, state, score, needsReview: false };
}

test("a cell shows where the work stands", () => {
  expect(toneOf(undefined, 3)).toBe("empty");
  expect(toneOf(grade("p", "queued", null), 3)).toBe("grading");
  expect(toneOf(grade("p", "grading", null), 3)).toBe("grading");
  expect(toneOf(grade("p", "failed", null), 3)).toBe("failed");
  expect(toneOf(grade("p", "graded", 3), 3)).toBe("full");
  expect(toneOf(grade("p", "graded", 1), 3)).toBe("part");
  expect(toneOf(grade("p", "graded", 0), 3)).toBe("zero");
});

test("a student's total counts only the problems graded so far", () => {
  const problems = [
    { id: "a", points: 3 },
    { id: "b", points: 2 },
    { id: "c", points: 2 },
  ];
  const grades = new Map([
    [cellKey(maya, "a"), grade("a", "graded", 2)],
    [cellKey(maya, "b"), grade("b", "queued", null)],
  ]);
  expect(studentTotal(maya, problems, grades)).toEqual({ earned: 2, outOf: 3 });
});

test("the grid lists students who are here first, and leaves out those waiting to be added", () => {
  const roster: Roster = [
    { id: StudentId.make("00000000-0000-4000-8000-000000000002"), name: "Ava", status: "listed" },
    { id: maya, name: "Maya", status: "joined" },
    { id: StudentId.make("00000000-0000-4000-8000-000000000003"), name: "Zoe", status: "waiting" },
  ];
  expect(rowsOf(roster, new Map()).map((student) => student.name)).toEqual(["Maya", "Ava"]);
});

test("a student whose work has arrived counts as here, even before the roster says so", () => {
  const roster: Roster = [{ id: maya, name: "Maya", status: "listed" }];
  const grades = new Map([[cellKey(maya, "a"), grade("a", "queued", null)]]);
  expect(rowsOf(roster, grades)).toEqual([{ id: maya, name: "Maya", status: "joined" }]);
});
