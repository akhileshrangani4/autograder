import { expect, test } from "bun:test";
import { mostMissed } from "./insights.ts";

const problems = [
  { id: "p1", rubric: [{ id: "a" }, { id: "b" }, { id: "c" }] },
  { id: "p2", rubric: [{ id: "d" }] },
];
const met = (problemId: string, ...ids: string[]) => ({
  problemId,
  criteria: ["a", "b", "c", "d"].map((id) => ({ id, met: ids.includes(id) })),
});

test("the step most students missed is named for each problem", () => {
  const work = [met("p1", "a", "b", "c"), met("p1", "a"), met("p1", "a", "c"), met("p2")];
  expect(mostMissed(problems, work)).toEqual([
    { problemId: "p1", criterionId: "b", missed: 2, graded: 3 },
    { problemId: "p2", criterionId: "d", missed: 1, graded: 1 },
  ]);
});

test("a blank submission counts as missing every step", () => {
  const work = [{ problemId: "p1", criteria: null }, met("p1", "a", "b")];
  expect(mostMissed(problems, work)).toEqual([
    { problemId: "p1", criterionId: "c", missed: 2, graded: 2 },
  ]);
});

test("a problem with nothing graded, or nothing missed, is left out", () => {
  expect(mostMissed(problems, [met("p1", "a", "b", "c")])).toEqual([]);
});

test("when steps tie, the earlier one in the rubric is named", () => {
  expect(mostMissed(problems, [met("p1", "c")])).toEqual([
    { problemId: "p1", criterionId: "a", missed: 1, graded: 1 },
  ]);
});
