import { Cause, Effect } from "effect";
import { HttpServerRequest, type HttpServerResponse } from "effect/http";

function path(url: string): string {
  return url.split("?")[0] ?? url;
}

/**
 * Logs a request only when it went wrong: the handler failed, or the answer is a 5xx.
 * A line for every request costs more than it tells, because a class saves a draft every few
 * seconds for each student.
 */
export function logFailures<E, R>(
  app: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
): Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  E,
  R | HttpServerRequest.HttpServerRequest
> {
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const about = { "http.method": request.method, "http.url": path(request.url) };
    return yield* app.pipe(
      Effect.tap((response) => {
        if (response.status < 500) return Effect.void;
        return Effect.logError("Sent HTTP response").pipe(
          Effect.annotateLogs({ ...about, "http.status": response.status }),
        );
      }),
      Effect.tapCause((cause) => {
        // A browser that closes the connection is not a failure.
        if (Cause.hasInterruptsOnly(cause)) return Effect.void;
        return Effect.logError(cause).pipe(Effect.annotateLogs(about));
      }),
    );
  });
}
