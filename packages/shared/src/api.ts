import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import {
  Assignment,
  AssignmentDraft,
  AssignmentId,
  AssignmentSummary,
  PublishRequest,
  WritingRequest,
} from "./assignment.ts";
import { StudentAuth, Teacher, TeacherAuth } from "./auth.ts";
import { ClassList, ClassListDraft } from "./class-list.ts";
import {
  AlreadyPublished,
  AssignmentLocked,
  AssignmentNotFound,
  ClassFull,
  ClassListNotFound,
  DatabaseUnavailable,
  InvalidImage,
  JoinCodeNotFound,
  NameInUse,
  NothingToGrade,
  NotOnList,
  ProblemNotFound,
  ScoreTooHigh,
  StudentNotFound,
  SubmissionNotFound,
  TooManyRequests,
  Unauthorized,
  WritingFailed,
} from "./errors.ts";
import { Insights } from "./insights.ts";
import {
  AddMeRequest,
  GradeUpdate,
  JoinCode,
  JoinedStudent,
  JoinInfo,
  JoinRequest,
  Roster,
  ScoreOverride,
  StudentAssignment,
  StudentId,
  StudentScore,
  SubmissionDetail,
  SubmissionReceipt,
  SubmissionRequest,
  WorkNote,
} from "./student.ts";
import { Draft, DraftReceipt, DraftRequest } from "./whiteboard.ts";

/** How often a held-open connection sends a comment line, so proxies do not close it as idle. */
const KEEP_ALIVE = "15 seconds";

export class SystemApi extends HttpApiGroup.make("system", { topLevel: true }).add(
  HttpApiEndpoint.get("health", "/health", {
    success: Schema.Struct({ status: Schema.Literal("ok") }),
    error: DatabaseUnavailable,
  }),
) {}

/**
 * A teacher has no login. Creating one returns a secret token, which the web app puts in the
 * teacher's link. The token is shown once and cannot be recovered.
 */
export class TeachersApi extends HttpApiGroup.make("teachers")
  .add(
    // Sent with the load-test key, it makes a teacher whose classes the simulated model grades.
    HttpApiEndpoint.post("create", "/teachers", {
      success: Schema.Struct({ token: Schema.String }),
      error: Unauthorized,
    }),
  )
  .add(HttpApiEndpoint.get("me", "/teacher", { success: Teacher }).middleware(TeacherAuth)) {}

/** A teacher's assignments. Each one is saved and loaded whole, problems and rubrics included. */
export class AssignmentsApi extends HttpApiGroup.make("assignments")
  .add(
    HttpApiEndpoint.post("create", "/", { payload: AssignmentDraft, success: Assignment }),
    HttpApiEndpoint.get("list", "/", { success: Schema.Array(AssignmentSummary) }),
    // AI writes a draft for the editor. Nothing is saved until the teacher saves it.
    HttpApiEndpoint.post("write", "/write", {
      payload: WritingRequest,
      success: AssignmentDraft,
      error: [WritingFailed, TooManyRequests],
    }),
    HttpApiEndpoint.get("get", "/:id", {
      params: { id: AssignmentId },
      success: Assignment,
      error: AssignmentNotFound,
    }),
    HttpApiEndpoint.put("replace", "/:id", {
      params: { id: AssignmentId },
      payload: AssignmentDraft,
      success: Assignment,
      error: [AssignmentNotFound, AssignmentLocked],
    }),
    HttpApiEndpoint.post("publish", "/:id/publish", {
      params: { id: AssignmentId },
      payload: PublishRequest,
      success: Assignment,
      error: [AssignmentNotFound, ClassListNotFound, AlreadyPublished],
    }),
    HttpApiEndpoint.get("roster", "/:id/students", {
      params: { id: AssignmentId },
      success: Roster,
      error: AssignmentNotFound,
    }),
    // Held open. Sends the roster as it stands now, then again each time it changes.
    HttpApiEndpoint.get("rosterLive", "/:id/students/live", {
      params: { id: AssignmentId },
      success: HttpApiSchema.StreamSse({ data: Roster, keepAlive: KEEP_ALIVE }),
      error: AssignmentNotFound,
    }),
    // Held open. Sends every submission as it stands now, then each change as it happens.
    HttpApiEndpoint.get("grades", "/:id/grades", {
      params: { id: AssignmentId },
      success: HttpApiSchema.StreamSse({ data: GradeUpdate, keepAlive: KEEP_ALIVE }),
      error: AssignmentNotFound,
    }),
    // Where the class got stuck: the rubric step most students missed on each problem.
    HttpApiEndpoint.get("insights", "/:id/insights", {
      params: { id: AssignmentId },
      success: Insights,
      error: AssignmentNotFound,
    }),
    // Puts a waiting student on the list, so they can join.
    HttpApiEndpoint.post("addStudent", "/:id/students/:studentId/add", {
      params: { id: AssignmentId, studentId: StudentId },
      success: Roster,
      error: [AssignmentNotFound, StudentNotFound],
    }),
  )
  .middleware(TeacherAuth)
  .prefix("/assignments") {}

/** A teacher's saved class lists, reused from one assignment to the next. */
export class ClassListsApi extends HttpApiGroup.make("classLists")
  .add(
    HttpApiEndpoint.post("create", "/", { payload: ClassListDraft, success: ClassList }),
    HttpApiEndpoint.get("list", "/", { success: Schema.Array(ClassList) }),
  )
  .middleware(TeacherAuth)
  .prefix("/class-lists") {}

/** Joining needs no account: a student gives the code, then their name. */
export class JoinApi extends HttpApiGroup.make("join")
  .add(
    HttpApiEndpoint.get("info", "/:code", {
      params: { code: JoinCode },
      success: JoinInfo,
      error: JoinCodeNotFound,
    }),
    HttpApiEndpoint.post("join", "/:code", {
      params: { code: JoinCode },
      payload: JoinRequest,
      success: JoinedStudent,
      error: [JoinCodeNotFound, NotOnList, NameInUse, ClassFull],
    }),
    // "My name isn't there". The student waits until the teacher adds them, then joins.
    HttpApiEndpoint.post("addMe", "/:code/add-me", {
      params: { code: JoinCode },
      payload: AddMeRequest,
      error: [JoinCodeNotFound, ClassFull],
    }),
  )
  .prefix("/join") {}

/** What a joined student can read. */
export class StudentApi extends HttpApiGroup.make("student")
  .add(
    HttpApiEndpoint.get("assignment", "/assignment", { success: StudentAssignment }),
    // Held open. Sends the student's scores as they stand now, then each one as it arrives.
    HttpApiEndpoint.get("scores", "/scores", {
      success: HttpApiSchema.StreamSse({ data: StudentScore, keepAlive: KEEP_ALIVE }),
    }),
    // Whiteboards not handed in yet, so a student who comes back finds their work.
    HttpApiEndpoint.get("drafts", "/drafts", { success: Schema.Array(Draft) }),
    // Saves the whiteboard as the student works. Each save replaces the one before.
    HttpApiEndpoint.put("saveDraft", "/problems/:problemId/draft", {
      params: { problemId: Schema.String.check(Schema.isUUID()) },
      payload: DraftRequest,
      success: DraftReceipt,
      error: ProblemNotFound,
    }),
    // One attempt per problem. Sending again returns the first receipt and changes nothing.
    HttpApiEndpoint.post("submit", "/problems/:problemId/submission", {
      params: { problemId: Schema.String.check(Schema.isUUID()) },
      payload: SubmissionRequest,
      success: SubmissionReceipt,
      error: [ProblemNotFound, InvalidImage],
    }),
  )
  .middleware(StudentAuth)
  .prefix("/student") {}

const SubmissionParams = {
  id: AssignmentId,
  submissionId: Schema.String.check(Schema.isUUID()),
};

/** What a teacher does with one submission from the report. */
export class ReviewApi extends HttpApiGroup.make("review")
  .add(
    // The whiteboard and what the model made of it.
    HttpApiEndpoint.get("open", "/:id/submissions/:submissionId", {
      params: SubmissionParams,
      success: SubmissionDetail,
      error: SubmissionNotFound,
    }),
    // The teacher's score replaces the model's, whatever state the submission was in.
    HttpApiEndpoint.post("score", "/:id/submissions/:submissionId/score", {
      params: SubmissionParams,
      payload: ScoreOverride,
      success: SubmissionDetail,
      error: [SubmissionNotFound, ScoreTooHigh],
    }),
    // One sentence on what the student wrote. Written by AI the first time, then kept.
    HttpApiEndpoint.post("note", "/:id/submissions/:submissionId/note", {
      params: SubmissionParams,
      success: WorkNote,
      error: [SubmissionNotFound, NothingToGrade, WritingFailed],
    }),
    // Sends the same whiteboard to the model again, for a grade that failed or looks wrong.
    HttpApiEndpoint.post("regrade", "/:id/submissions/:submissionId/regrade", {
      params: SubmissionParams,
      success: SubmissionDetail,
      error: [SubmissionNotFound, NothingToGrade],
    }),
    // Clears the attempt, so the student may hand the problem in again.
    HttpApiEndpoint.post("reset", "/:id/submissions/:submissionId/reset", {
      params: SubmissionParams,
      error: SubmissionNotFound,
    }),
  )
  .middleware(TeacherAuth)
  .prefix("/assignments") {}

/** How much grading work is waiting. Only for a caller that holds the load-test key. */
export class LoadTestApi extends HttpApiGroup.make("loadTest").add(
  HttpApiEndpoint.get("stats", "/load-test/stats", {
    success: Schema.Struct({ queued: Schema.Number, grading: Schema.Number }),
    error: Unauthorized,
  }),
) {}

/** Every endpoint the server offers. The web app builds its typed client from it. */
export class Api extends HttpApi.make("autograder")
  .add(SystemApi)
  .add(TeachersApi)
  .add(AssignmentsApi)
  .add(ReviewApi)
  .add(ClassListsApi)
  .add(JoinApi)
  .add(StudentApi)
  .add(LoadTestApi) {}
