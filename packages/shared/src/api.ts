import { Context, Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
} from "effect/http-api";
import {
  Assignment,
  AssignmentDraft,
  AssignmentId,
  AssignmentSummary,
  PublishRequest,
  WritingRequest,
} from "./assignment.ts";
import { ClassList, ClassListDraft } from "./class-list.ts";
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
import { Draft, DraftRequest } from "./whiteboard.ts";

/** How often a held-open connection sends a comment line, so proxies do not close it as idle. */
const KEEP_ALIVE = "15 seconds";

/** The API cannot reach its database right now. */
export class DatabaseUnavailable extends Schema.TaggedError<DatabaseUnavailable>()(
  "DatabaseUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

/** The request has no teacher token, or one that matches no teacher. */
export class Unauthorized extends Schema.TaggedError<Unauthorized>()(
  "Unauthorized",
  {},
  { httpApiStatus: 401 },
) {}

/** No assignment with that id belongs to this teacher. */
export class AssignmentNotFound extends Schema.TaggedError<AssignmentNotFound>()(
  "AssignmentNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** No class list with that id belongs to this teacher. */
export class ClassListNotFound extends Schema.TaggedError<ClassListNotFound>()(
  "ClassListNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The AI could not write the problems this time. Asking again may work. */
export class WritingFailed extends Schema.TaggedError<WritingFailed>()(
  "WritingFailed",
  {},
  { httpApiStatus: 502 },
) {}

/** This address has asked the AI to write too often in the last hour. */
export class TooManyRequests extends Schema.TaggedError<TooManyRequests>()(
  "TooManyRequests",
  {},
  { httpApiStatus: 429 },
) {}

/** No student with that id is in this assignment. */
export class StudentNotFound extends Schema.TaggedError<StudentNotFound>()(
  "StudentNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The assignment already has a join code. Publishing happens once. */
export class AlreadyPublished extends Schema.TaggedError<AlreadyPublished>()(
  "AlreadyPublished",
  {},
  { httpApiStatus: 409 },
) {}

/** No published assignment has that join code. */
export class JoinCodeNotFound extends Schema.TaggedError<JoinCodeNotFound>()(
  "JoinCodeNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The assignment uses a class list and this name is not on it. */
export class NotOnList extends Schema.TaggedError<NotOnList>()(
  "NotOnList",
  {},
  { httpApiStatus: 403 },
) {}

/** Someone already joined with this name. The student must confirm it is them to continue. */
export class NameInUse extends Schema.TaggedError<NameInUse>()(
  "NameInUse",
  {},
  { httpApiStatus: 409 },
) {}

/** The assignment already has as many students as it allows. */
export class ClassFull extends Schema.TaggedError<ClassFull>()(
  "ClassFull",
  {},
  { httpApiStatus: 409 },
) {}

/** The student's assignment has no problem with that id. */
export class ProblemNotFound extends Schema.TaggedError<ProblemNotFound>()(
  "ProblemNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** No submission with that id in this teacher's assignment. */
export class SubmissionNotFound extends Schema.TaggedError<SubmissionNotFound>()(
  "SubmissionNotFound",
  {},
  { httpApiStatus: 404 },
) {}

/** The score is more than the problem is worth. */
export class ScoreTooHigh extends Schema.TaggedError<ScoreTooHigh>()(
  "ScoreTooHigh",
  {},
  { httpApiStatus: 400 },
) {}

/** A blank submission has no whiteboard for the model to read. */
export class NothingToGrade extends Schema.TaggedError<NothingToGrade>()(
  "NothingToGrade",
  {},
  { httpApiStatus: 409 },
) {}

/** The upload is not a PNG image. */
export class InvalidImage extends Schema.TaggedError<InvalidImage>()(
  "InvalidImage",
  {},
  { httpApiStatus: 400 },
) {}

/** A student has already submitted work, so the problems and rubrics can no longer change. */
export class AssignmentLocked extends Schema.TaggedError<AssignmentLocked>()(
  "AssignmentLocked",
  {},
  { httpApiStatus: 409 },
) {}

export const TeacherId = Schema.String.pipe(Schema.brand("TeacherId"));
export type TeacherId = typeof TeacherId.Type;

export const Teacher = Schema.Struct({ id: TeacherId });
export type Teacher = typeof Teacher.Type;

/** The teacher who sent the request, worked out from the token in their secret link. */
export class CurrentTeacher extends Context.Service<CurrentTeacher, Teacher>()(
  "autograder/CurrentTeacher",
) {}

/** Requires `Authorization: Bearer <teacher token>` and provides `CurrentTeacher`. */
export class TeacherAuth extends HttpApiMiddleware.Service<
  TeacherAuth,
  { provides: CurrentTeacher; requires: never }
>()("autograder/TeacherAuth", {
  requiredForClient: true,
  security: { bearer: HttpApiSecurity.bearer },
  error: Unauthorized,
}) {}

/** The student who sent the request, with the assignment they joined. */
export class CurrentStudent extends Context.Service<
  CurrentStudent,
  { readonly id: StudentId; readonly name: string; readonly assignmentId: string }
>()("autograder/CurrentStudent") {}

/** Requires `Authorization: Bearer <student id>` and provides `CurrentStudent`. */
export class StudentAuth extends HttpApiMiddleware.Service<
  StudentAuth,
  { provides: CurrentStudent; requires: never }
>()("autograder/StudentAuth", {
  requiredForClient: true,
  security: { bearer: HttpApiSecurity.bearer },
  error: Unauthorized,
}) {}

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
    HttpApiEndpoint.post("create", "/teachers", {
      success: Schema.Struct({ token: Schema.String }),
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

/** Every endpoint the server offers. The web app and the load test build typed clients from it. */
export class Api extends HttpApi.make("autograder")
  .add(SystemApi)
  .add(TeachersApi)
  .add(AssignmentsApi)
  .add(ReviewApi)
  .add(ClassListsApi)
  .add(JoinApi)
  .add(StudentApi) {}
