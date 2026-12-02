import { Context, Schema } from "effect";
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";
import { Unauthorized } from "./errors.ts";
import type { StudentId } from "./student.ts";

// Who is asking. A teacher sends their link token and a student sends their student id.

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
