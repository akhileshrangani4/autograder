import { expect, test } from "bun:test";
import { gradeFrom } from "./scoring.ts";

const rubric = [
  { id: "a", description: "Subtracts 5 from both sides", points: 2 },
  { id: "b", description: "States x = 5", points: 1 },
];

test("the score is the points of every criterion the model says is met", () => {
  const grade = gradeFrom(rubric, [
    { id: "a", probability: 0.9 },
    { id: "b", probability: 0.1 },
  ]);
  expect(grade).toEqual({
    score: 2,
    needsReview: false,
    criteria: [
      { id: "a", met: true },
      { id: "b", met: false },
    ],
  });
});

test("a probability of exactly one half counts as met", () => {
  const grade = gradeFrom(rubric, [
    { id: "a", probability: 0.5 },
    { id: "b", probability: 0.49 },
  ]);
  expect(grade.score).toBe(2);
});

test("an answer that is too close to call sends the grade for review", () => {
  const close = gradeFrom(rubric, [
    { id: "a", probability: 0.6 },
    { id: "b", probability: 0.95 },
  ]);
  expect(close.needsReview).toBe(true);
  expect(close.score).toBe(3);

  const edges = gradeFrom(rubric, [
    { id: "a", probability: 0.65 },
    { id: "b", probability: 0.35 },
  ]);
  expect(edges.needsReview).toBe(false);
});

test("a criterion with no answer is not met and sends the grade for review", () => {
  const grade = gradeFrom(rubric, [{ id: "a", probability: 0.9 }]);
  expect(grade.score).toBe(2);
  expect(grade.needsReview).toBe(true);
});
