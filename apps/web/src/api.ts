import { Api, StudentAuth, TeacherAuth } from "@autograder/shared";
import { Effect, Layer, type Result } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api";

const BASE_URL: string = import.meta.env["VITE_API_URL"] ?? "http://localhost:3000";

const makeClient = HttpApiClient.make(Api, { baseUrl: BASE_URL });
/** Every endpoint of the API, typed from the same definition the server uses. */
export type Client = Effect.Success<typeof makeClient>;

/** The layers a call needs. `key` is the teacher's link token or the student's id. */
function services(key: string) {
  const withKey: Parameters<typeof HttpApiMiddleware.layerClient<TeacherAuth, never, never>>[1] = ({
    request,
    next,
  }) => next(HttpClientRequest.bearerToken(request, key));
  return Layer.mergeAll(
    FetchHttpClient.layer,
    HttpApiMiddleware.layerClient(TeacherAuth, withKey),
    HttpApiMiddleware.layerClient(StudentAuth, withKey),
  );
}

/**
 * Makes one API call and returns its outcome as a value: `Success` with the answer, or `Failure`
 * with what went wrong. Nothing is thrown.
 */
export function call<A, E>(
  key: string,
  use: (client: Client) => Effect.Effect<A, E>,
): Promise<Result.Result<A, E>> {
  return makeClient.pipe(
    Effect.flatMap(use),
    Effect.provide(services(key)),
    // Tracing headers would be extra headers the API has not cleared a browser to send.
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    Effect.result,
    Effect.runPromise,
  );
}
