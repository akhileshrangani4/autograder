import type { RubricCriterion } from "@autograder/shared";

export type EvalProblem = {
  readonly id: string;
  readonly prompt: string;
  readonly answer: string;
  readonly criteria: readonly RubricCriterion[];
};

/** The kinds of answer drawn for every problem, so each model sees right, nearly right and wrong work. */
export const VARIANTS = [
  { id: "correct", hint: "Solve it correctly, showing each step." },
  { id: "slip", hint: "Use the right method but make one arithmetic mistake." },
  { id: "wrong-method", hint: "Use a wrong method and reach a wrong answer." },
  { id: "messy", hint: "Solve it correctly but messily: cramped, crossed out, uneven." },
] as const;

export const PROBLEMS: readonly EvalProblem[] = [
  {
    id: "linear",
    prompt: "Solve for x: 3x + 5 = 20",
    answer: "x = 5",
    criteria: [
      { id: "subtract", description: "Subtracts 5 from both sides to get 3x = 15", points: 1 },
      { id: "divide", description: "Divides both sides by 3", points: 1 },
      { id: "answer", description: "States the final answer x = 5", points: 1 },
    ],
  },
  {
    id: "system",
    prompt: "Solve the system: y = 2x + 1 and x + y = 10",
    answer: "x = 3, y = 7",
    criteria: [
      {
        id: "substitute",
        description: "Substitutes 2x + 1 for y to get x + 2x + 1 = 10",
        points: 1,
      },
      { id: "solve-x", description: "Solves to get x = 3", points: 1 },
      { id: "solve-y", description: "Finds y = 7", points: 1 },
    ],
  },
  {
    id: "rectangle",
    prompt: "A rectangle has a perimeter of 30 and a length of 9. Find its width.",
    answer: "width = 6",
    criteria: [
      {
        id: "set-up",
        description: "Sets up an equation for the perimeter, such as 2(9) + 2w = 30",
        points: 1,
      },
      { id: "solve", description: "Solves the equation correctly for the width", points: 1 },
      { id: "answer", description: "States the final answer, width = 6", points: 1 },
    ],
  },
];
