import { Schema } from "effect";
import { ClassListId } from "./class-list.ts";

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

/** What a problem is worth: the points of every line of its rubric. */
export function pointsOf(rubric: readonly { readonly points: number }[]): number {
  return rubric.reduce((sum, criterion) => sum + criterion.points, 0);
}

export const Problem = Schema.Struct({
  id: Schema.String,
  prompt: ProblemText,
  /** The correct answer. Teachers see it. Students never do. */
  answer: ProblemText,
  rubric: Schema.Array(RubricCriterion),
});
export type Problem = typeof Problem.Type;

/** How students get into a published assignment. */
export const JoinMode = Schema.Literals(["list", "open"]);
export type JoinMode = typeof JoinMode.Type;

export const Assignment = Schema.Struct({
  id: AssignmentId,
  title: Title,
  problems: Schema.Array(Problem),
  /** The 6-digit code students type to join. Null until the assignment is published. */
  joinCode: Schema.NullOr(Schema.String),
  joinMode: Schema.NullOr(JoinMode),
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

/** The most problems AI writes in one go. */
export const MAX_WRITTEN_PROBLEMS = 10;

/**
 * What to have AI write. From a topic it writes the problems too. From the teacher's own
 * problems it keeps their wording and adds the answers and rubrics.
 */
export const WritingRequest = Schema.Union([
  Schema.Struct({
    from: Schema.Literal("topic"),
    topic: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
    count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_WRITTEN_PROBLEMS })),
  }),
  Schema.Struct({
    from: Schema.Literal("problems"),
    text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000)),
  }),
]);
export type WritingRequest = typeof WritingRequest.Type;

/** One row of the teacher's home page. */
export const AssignmentSummary = Schema.Struct({
  id: AssignmentId,
  title: Schema.String,
  problemCount: Schema.Int,
  joinCode: Schema.NullOr(Schema.String),
});
export type AssignmentSummary = typeof AssignmentSummary.Type;

/**
 * How to publish: "list" means students pick their name from one of the teacher's class lists,
 * and "open" means students type their own name.
 */
export const PublishRequest = Schema.Union([
  Schema.Struct({ joinMode: Schema.Literal("list"), classListId: ClassListId }),
  Schema.Struct({ joinMode: Schema.Literal("open") }),
]);
export type PublishRequest = typeof PublishRequest.Type;
