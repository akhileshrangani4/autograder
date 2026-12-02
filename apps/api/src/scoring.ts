import type { RubricCriterion } from "@autograder/shared";

// Turns the model's answers into a grade. Pure: values in, values out.

/** A criterion counts as met at this probability or higher. */
export const MET_AT = 0.5;
/** A probability between these two is too close to call, so the teacher is asked to look. */
export const UNSURE_FROM = 0.35;
export const UNSURE_TO = 0.65;

/** The model's answer for one rubric criterion: how likely the work meets it, from 0 to 1. */
export type Answer = { readonly id: string; readonly probability: number };

export type Grade = {
  readonly score: number;
  readonly needsReview: boolean;
  readonly criteria: readonly { readonly id: string; readonly met: boolean }[];
};

function isUnsure(probability: number): boolean {
  return probability > UNSURE_FROM && probability < UNSURE_TO;
}

/**
 * The score is the points of every criterion the model says is met. A criterion with no answer
 * is not met and sends the grade to the teacher for review.
 */
export function gradeFrom(rubric: readonly RubricCriterion[], answers: readonly Answer[]): Grade {
  const byId = new Map(answers.map((answer) => [answer.id, answer.probability]));
  let score = 0;
  let needsReview = false;
  const criteria = rubric.map((criterion) => {
    const probability = byId.get(criterion.id);
    if (probability === undefined) {
      needsReview = true;
      return { id: criterion.id, met: false };
    }
    if (isUnsure(probability)) needsReview = true;
    const met = probability >= MET_AT;
    if (met) score += criterion.points;
    return { id: criterion.id, met };
  });
  return { score, needsReview, criteria };
}
