/** One line of a rubric: something the work either shows or does not, worth some points. */
export type RubricCriterion = {
  readonly id: string;
  readonly description: string;
  readonly points: number;
};
