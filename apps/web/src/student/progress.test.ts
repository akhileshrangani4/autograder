import { expect, test } from "bun:test";
import type { StudentScore } from "@autograder/shared";
import { afterReopen, encouragement, nextOpen, total } from "./progress.ts";

const ids = ["a", "b", "c"];
const done = (problemId: string, score: number | null = null): [string, StudentScore] => {
  let state: StudentScore["state"] = "queued";
  if (score !== null) state = "graded";
  return [problemId, { problemId, state, score }];
};

test("after handing in, the student goes to the next problem not yet handed in", () => {
  expect(nextOpen(ids, new Map([done("a")]), 0)).toBe(1);
  expect(nextOpen(ids, new Map([done("a"), done("b")]), 0)).toBe(2);
});

test("a skipped problem is come back to once the later ones are handed in", () => {
  expect(nextOpen(ids, new Map([done("b"), done("c")]), 2)).toBe(0);
});

test("there is nowhere to go once everything is handed in", () => {
  expect(nextOpen(ids, new Map([done("a"), done("b"), done("c")]), 2)).toBeUndefined();
});

test("the encouraging line follows the score and says nothing about the answer", () => {
  expect(encouragement(3, 3)).toBe("You nailed it.");
  expect(encouragement(2, 3)).toBe("Good work. Most of it is there.");
  expect(encouragement(1, 3)).toBe("You're part of the way there. Keep going.");
  expect(encouragement(0, 3)).toBe("That one was tough. On to the next.");
});

test("the total counts only problems that have a score", () => {
  const problems = ids.map((id) => ({ id, points: 3 }));
  const scores = new Map([done("a", 2), done("b")]);
  expect(total(problems, scores)).toEqual({ earned: 2, outOf: 3, pending: 2 });
});

test("when the teacher reopens a problem, a student who is not mid-problem is taken to it", () => {
  const allIn = new Map([done("a", 1), done("b", 0), done("c", 2)]);
  expect(afterReopen(ids, allIn, 2, "a")).toBe(0);
});

test("a student in the middle of another problem stays on it when one is reopened", () => {
  const working = new Map([done("a", 1)]);
  expect(afterReopen(ids, working, 1, "a")).toBeUndefined();
});
