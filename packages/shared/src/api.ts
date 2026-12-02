import { Context, Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSecurity,
} from "effect/http-api";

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

/** Every endpoint the server offers. The web app and the load test build typed clients from it. */
export class Api extends HttpApi.make("autograder").add(SystemApi).add(TeachersApi) {}
