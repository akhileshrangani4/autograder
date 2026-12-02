import { Schema } from "effect";

// The shapes of an assignment as the API sends and receives it, with the limits a teacher can hit.

export const MAX_PROBLEMS = 20;
export const MAX_CRITERIA = 6;
export const MAX_POINTS = 10;

const Title = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120));
const ProblemText = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000));
const CriterionText = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300));
const Points = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_POINTS }));

export const AssignmentId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("AssignmentId"));
export type AssignmentId = typeof AssignmentId.Type;

/** One line of a rubric: something the work either shows or does not, worth some points. */
export const RubricCriterion = Schema.Struct({
  id: Schema.String,
  description: CriterionText,
  points: Points,
});
export type RubricCriterion = typeof RubricCriterion.Type;

export const Problem = Schema.Struct({
  id: Schema.String,
  prompt: ProblemText,
  /** The correct answer. Teachers see it. Students never do. */
  answer: ProblemText,
  rubric: Schema.Array(RubricCriterion),
});
export type Problem = typeof Problem.Type;

export const Assignment = Schema.Struct({
  id: AssignmentId,
  title: Title,
  problems: Schema.Array(Problem),
});
export type Assignment = typeof Assignment.Type;

/** What a teacher sends to create or replace an assignment. The server assigns the ids. */
export const AssignmentDraft = Schema.Struct({
  title: Title,
  problems: Schema.Array(
    Schema.Struct({
      prompt: ProblemText,
      answer: ProblemText,
      rubric: Schema.Array(Schema.Struct({ description: CriterionText, points: Points })).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(MAX_CRITERIA),
      ),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_PROBLEMS)),
});
export type AssignmentDraft = typeof AssignmentDraft.Type;

/** One row of the teacher's home page. */
export const AssignmentSummary = Schema.Struct({
  id: AssignmentId,
  title: Schema.String,
  problemCount: Schema.Int,
});
export type AssignmentSummary = typeof AssignmentSummary.Type;
