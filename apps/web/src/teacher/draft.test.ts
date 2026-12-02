import { expect, test } from "bun:test";
import type { AssignmentDraft } from "@autograder/shared";
import { clampPoints, emptyDraft, fromDraft, missing, toDraft, withWritten } from "./draft.ts";

const written: AssignmentDraft = {
  title: "Linear equations",
  problems: [
    {
      prompt: "Solve 3x + 5 = 20",
      answer: "x = 5",
      rubric: [{ description: "States x = 5", points: 2 }],
    },
  ],
};

test("an assignment survives a trip through the editor unchanged", () => {
  expect(toDraft(fromDraft(written))).toEqual(written);
});

test("saving trims the spaces a teacher leaves around what they type", () => {
  const editor = fromDraft(written);
  expect(toDraft({ ...editor, title: "  Linear equations " }).title).toBe("Linear equations");
});

test("AI writing fills an empty editor", () => {
  expect(toDraft(withWritten(emptyDraft(), written))).toEqual(written);
});

test("AI writing adds to what the teacher typed and never replaces it", () => {
  const typed = fromDraft({ ...written, title: "My quiz" });
  const both = toDraft(withWritten(typed, written));
  expect(both.title).toBe("My quiz");
  expect(both.problems).toHaveLength(2);
});

test("an assignment never grows past 20 problems", () => {
  const many = { ...written, problems: Array.from({ length: 15 }, () => written.problems[0]) };
  const full = withWritten(fromDraft(many as AssignmentDraft), many as AssignmentDraft);
  expect(full.problems).toHaveLength(20);
});

test("the editor says in plain words what is still missing", () => {
  expect(missing(emptyDraft())).toEqual([
    "Give the assignment a title.",
    "Problem 1 needs the problem itself.",
    "Problem 1 needs a correct answer.",
    "Problem 1 has a rubric line with nothing written in it.",
  ]);
  expect(missing(fromDraft(written))).toEqual([]);
});

test("points stay a whole number from 1 to 10", () => {
  expect([0, 2.6, 99, Number.NaN].map(clampPoints)).toEqual([1, 3, 10, 1]);
});
