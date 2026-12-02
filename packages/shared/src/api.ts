import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

/** The API cannot reach its database right now. */
export class DatabaseUnavailable extends Schema.TaggedError<DatabaseUnavailable>()(
  "DatabaseUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

export class SystemApi extends HttpApiGroup.make("system", { topLevel: true }).add(
  HttpApiEndpoint.get("health", "/health", {
    success: Schema.Struct({ status: Schema.Literal("ok") }),
    error: DatabaseUnavailable,
  }),
) {}

/** Every endpoint the server offers. The web app and the load test build typed clients from it. */
export class Api extends HttpApi.make("autograder").add(SystemApi) {}
