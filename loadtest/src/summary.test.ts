import { expect, test } from "bun:test";
import { type Outcome, percentile, render, summarize } from "./summary.ts";

function outcome(id: string | null, change: Partial<Outcome> = {}): Outcome {
  return {
    classIndex: 0,
    student: "Maya",
    problem: 0,
    sentAtMs: 0,
    ackMs: 20,
    scoreMs: 1000,
    state: "graded",
    attempts: 1,
    submissionId: id,
    ...change,
  };
}

test("a percentile is the value that share of the numbers fall at or below", () => {
  const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  expect(percentile(numbers, 0.5)).toBe(5);
  expect(percentile(numbers, 0.95)).toBe(10);
  expect(percentile([7], 0.99)).toBe(7);
  expect(percentile([], 0.5)).toBe(0);
});

test("a run where everything was graded reports the times and nothing lost", () => {
  const outcomes = [
    outcome("a", { scoreMs: 800 }),
    outcome("b", { scoreMs: 1200 }),
    outcome("c", { scoreMs: 4000, attempts: 3 }),
  ];
  const audit = new Map([
    ["a", "graded"],
    ["b", "graded"],
    ["c", "graded"],
  ]);
  const samples = [
    { atMs: 0, queued: 2, grading: 1 },
    { atMs: 1000, queued: 0, grading: 3 },
  ];
  expect(summarize(outcomes, samples, audit)).toMatchObject({
    submissions: 3,
    saved: 3,
    notSaved: 0,
    retries: 2,
    graded: 3,
    lost: 0,
    notShown: 0,
    submitToScoreMs: { p50: 1200, p95: 4000, max: 4000 },
    peakQueued: 2,
    peakGrading: 3,
  });
});

test("work the API confirmed that nobody ever saw finished is lost", () => {
  const unseen = { scoreMs: null, state: "none" } as const;
  const outcomes = [outcome("a"), outcome("gone", unseen), outcome("stuck", unseen)];
  const audit = new Map([
    ["a", "graded"],
    ["stuck", "queued"],
  ]);
  expect(summarize(outcomes, [], audit)).toMatchObject({ saved: 3, graded: 1, lost: 2 });
});

test("work the API never confirmed is not saved, and is not counted as lost", () => {
  const outcomes = [outcome(null, { ackMs: null, scoreMs: null, state: "none", attempts: 4 })];
  expect(summarize(outcomes, [], new Map())).toMatchObject({ saved: 0, notSaved: 1, lost: 0 });
});

test("a grade the model could not give, and a score that never showed, are counted apart", () => {
  const outcomes = [
    outcome("a", { state: "failed" }),
    outcome("b", { scoreMs: null, state: "none" }),
  ];
  const audit = new Map([
    ["a", "failed"],
    ["b", "graded"],
  ]);
  const summary = summarize(outcomes, [], audit);
  expect(summary).toMatchObject({ graded: 1, failedToGrade: 1, notShown: 1, lost: 0 });
  expect(render(summary)).toContain("Lost                  0");
});

test("when the report could not be read, a score the student saw still counts as finished", () => {
  expect(summarize([outcome("a")], [], new Map())).toMatchObject({ graded: 1, lost: 0 });
});
