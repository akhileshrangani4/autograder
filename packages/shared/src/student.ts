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

/** The student's id is also their key: the web app sends it with every later request. */
export const JoinedStudent = Schema.Struct({ studentId: StudentId, name: Schema.String });
export type JoinedStudent = typeof JoinedStudent.Type;

/** The assignment as a student sees it: prompts only. */
export const StudentAssignment = Schema.Struct({
  title: Schema.String,
  studentName: Schema.String,
  problems: Schema.Array(Schema.Struct({ id: Schema.String, prompt: Schema.String })),
});
export type StudentAssignment = typeof StudentAssignment.Type;
