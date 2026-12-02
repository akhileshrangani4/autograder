import { Schema } from "effect";
import { JoinMode } from "./assignment.ts";

// What a student sends and sees. Nothing here carries a correct answer or a rubric.

export const JoinCode = Schema.String.check(Schema.isPattern(/^\d{6}$/));

export const StudentName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(60));

export const StudentId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("StudentId"));
export type StudentId = typeof StudentId.Type;

/** What the join screen shows once the code is typed. */
export const JoinInfo = Schema.Struct({
  title: Schema.String,
  joinMode: JoinMode,
  /** The class list to pick from. Empty when students type their own name. */
  names: Schema.Array(Schema.Struct({ name: Schema.String, joined: Schema.Boolean })),
});
export type JoinInfo = typeof JoinInfo.Type;

export const JoinRequest = Schema.Struct({
  name: StudentName,
  /** True once the student has confirmed "Continue as Maya?" for a name already in use. */
  resume: Schema.Boolean,
});
export type JoinRequest = typeof JoinRequest.Type;

/** "My name isn't there": the student asks the teacher to add them. */
export const AddMeRequest = Schema.Struct({ name: StudentName });
export type AddMeRequest = typeof AddMeRequest.Type;

/**
 * Where a student stands: `listed` is on the class list but not here yet, `waiting` has asked
 * the teacher to be added, `joined` is in.
 */
export const RosterStatus = Schema.Literals(["listed", "waiting", "joined"]);
export type RosterStatus = typeof RosterStatus.Type;

/** The teacher's view of who is in the class for one assignment. */
export const Roster = Schema.Array(
  Schema.Struct({ id: StudentId, name: Schema.String, status: RosterStatus }),
);
export type Roster = typeof Roster.Type;

/** The student's id is also their key: the web app sends it with every later request. */
export const JoinedStudent = Schema.Struct({ studentId: StudentId, name: Schema.String });
export type JoinedStudent = typeof JoinedStudent.Type;

/** The assignment as a student sees it: prompts only. */
export const StudentAssignment = Schema.Struct({
  title: Schema.String,
  studentName: Schema.String,
  problems: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      prompt: Schema.String,
      /** The most the problem is worth, so a score can be shown as "2 / 3". */
      points: Schema.Number,
    }),
  ),
});
export type StudentAssignment = typeof StudentAssignment.Type;

/** The largest whiteboard image the API accepts, in bytes. */
export const MAX_IMAGE_BYTES = 300_000;

/**
 * One attempt at one problem: the whiteboard as a base64 PNG, or `blank` when the student
 * chose to submit nothing.
 */
export const SubmissionRequest = Schema.Union([
  Schema.Struct({
    blank: Schema.Literal(false),
    // Base64 is 4 characters for every 3 bytes.
    png: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_IMAGE_BYTES * 1.34)),
  }),
  Schema.Struct({ blank: Schema.Literal(true) }),
]);
export type SubmissionRequest = typeof SubmissionRequest.Type;

export const SubmissionState = Schema.Literals(["queued", "grading", "graded", "failed"]);
export type SubmissionState = typeof SubmissionState.Type;

/**
 * What a held-open connection can report about a submission: its state, or `reset` when the
 * teacher has cleared the attempt so the student may try again.
 */
export const LiveState = Schema.Literals(["queued", "grading", "graded", "failed", "reset"]);
export type LiveState = typeof LiveState.Type;

/** One problem's progress, as pushed to the student: the state and the score, nothing more. */
export const StudentScore = Schema.Struct({
  problemId: Schema.String,
  state: LiveState,
  /** Null until graded. */
  score: Schema.NullOr(Schema.Number),
});
export type StudentScore = typeof StudentScore.Type;

/** One submission's progress, as pushed to the teacher's report. */
export const GradeUpdate = Schema.Struct({
  submissionId: Schema.String,
  studentId: StudentId,
  problemId: Schema.String,
  state: LiveState,
  score: Schema.NullOr(Schema.Number),
  /** True when the model was unsure and the teacher should look. */
  needsReview: Schema.Boolean,
});
export type GradeUpdate = typeof GradeUpdate.Type;

/** What the student gets back at once. The score arrives later. */
export const SubmissionReceipt = Schema.Struct({
  submissionId: Schema.String,
  state: SubmissionState,
});
export type SubmissionReceipt = typeof SubmissionReceipt.Type;

/** One submission as the teacher sees it when they open a cell of the report. */
export const SubmissionDetail = Schema.Struct({
  submissionId: Schema.String,
  studentName: Schema.String,
  problemId: Schema.String,
  state: SubmissionState,
  score: Schema.NullOr(Schema.Number),
  needsReview: Schema.Boolean,
  /** True once the teacher has set the score by hand. */
  overridden: Schema.Boolean,
  /** Which rubric criteria the model said were met. Null until graded. */
  criteria: Schema.NullOr(Schema.Array(Schema.Struct({ id: Schema.String, met: Schema.Boolean }))),
  /** The whiteboard as a base64 PNG. Null for a blank submission. */
  png: Schema.NullOr(Schema.String),
});
export type SubmissionDetail = typeof SubmissionDetail.Type;

/** The score a teacher gives by hand. It replaces the model's. */
export const ScoreOverride = Schema.Struct({
  score: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type ScoreOverride = typeof ScoreOverride.Type;

/** One sentence on what the student wrote, for the teacher. */
export const WorkNote = Schema.Struct({ note: Schema.String });
export type WorkNote = typeof WorkNote.Type;
