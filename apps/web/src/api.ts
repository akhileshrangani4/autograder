import { Api, StudentAuth, TeacherAuth } from "@autograder/shared";
import { Effect, Fiber, Layer, type Result, Schedule, Stream } from "effect";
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
  // True for a call made as the page closes. The browser then finishes it after the page is gone.
  leaving = false,
): Promise<Result.Result<A, E>> {
  return makeClient.pipe(
    Effect.flatMap(use),
    Effect.provide(services(key)),
    Effect.provideService(FetchHttpClient.RequestInit, { keepalive: leaving }),
    // Tracing headers would be extra headers the API has not cleared a browser to send.
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    Effect.result,
    Effect.runPromise,
  );
}

/**
 * Holds a connection open and passes on each event the server sends, until the returned
 * function is called. If the connection drops it is opened again, and the server starts each
 * connection with the current state, so nothing is missed.
 */
export function follow<A, E, E2>(
  key: string,
  open: (client: Client) => Effect.Effect<Stream.Stream<A, E>, E2>,
  onEvent: (event: A) => void,
): () => void {
  const listening = makeClient.pipe(
    Effect.flatMap(open),
    Effect.flatMap(Stream.runForEach((event) => Effect.sync(() => onEvent(event)))),
    Effect.ignore,
    Effect.repeat(Schedule.spaced("2 seconds")),
    Effect.provide(services(key)),
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
  );
  const fiber = Effect.runFork(listening);
  return () => {
    Effect.runFork(Fiber.interrupt(fiber));
  };
}
