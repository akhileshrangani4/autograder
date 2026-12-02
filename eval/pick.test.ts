import { expect, test } from "bun:test";
import { pickSamples, yesNoQuestions } from "./pick.ts";

function row(sha: string, problemId: string, answers: readonly string[]): Record<string, string> {
  return {
    "Problem ID": problemId,
    "Image Name": `${sha}.jpeg`,
    "Image URL": `https://example.test/${sha}.jpeg`,
    "Image SHA256": sha,
    "QA Teacher": JSON.stringify(
      answers.map((answer, index) => ({ question: `Is this question ${index}?`, answer })),
    ),
  };
}

test("keeps only questions the teacher answered yes or no", () => {
  const qa = JSON.stringify([
    { question: " Did the student draw a number line?", answer: "Yes, they did." },
    { question: "Is the answer correct?", answer: "No" },
    { question: "What strategy was used?", answer: "Not a yes or no answer." },
    { question: "What errors does the student make?", answer: "No errors." },
  ]);
  expect(yesNoQuestions(qa)).toEqual([
    { text: "Did the student draw a number line?", expected: true },
    { text: "Is the answer correct?", expected: false },
  ]);
});

test("takes one image per problem and skips images with too few yes/no questions", () => {
  const samples = pickSamples([
    row("bbbb", "p1", ["Yes", "No"]),
    row("aaaa", "p1", ["Yes", "Yes"]),
    row("cccc", "p2", ["Yes", "It depends"]),
    row("dddd", "p3", ["No", "No", "Yes"]),
  ]);
  expect(samples.map((sample) => sample.sha256)).toEqual(["aaaa", "dddd"]);
});

test("prefers the answer that is rarer so far, to keep yes and no balanced", () => {
  const samples = pickSamples([
    row("aaaa", "p1", ["Yes", "Yes", "No"]),
    row("bbbb", "p2", ["Yes", "Yes", "No", "No"]),
  ]);
  const second = samples[1]?.questions.map((question) => question.expected);
  expect(second).toEqual([false, false]);
});
