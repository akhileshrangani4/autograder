import type { RubricCriterion } from "@autograder/shared";
import { Config, Context, Effect, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { Answer } from "./scoring.ts";

const DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions";
const MODEL = "liquid/d1.3-ultra";

/** One student's work on one problem, and what to judge it against. */
export type GradeRequest = {
  readonly prompt: string;
  readonly answer: string;
  readonly rubric: readonly RubricCriterion[];
  readonly png: Uint8Array;
};

/** The model gave no usable answer. `retryable` says whether asking again could help. */
export class GraderError extends Schema.TaggedError<GraderError>()("GraderError", {
  reason: Schema.String,
  retryable: Schema.Boolean,
}) {}

const DecisionsResponse = Schema.Struct({
  answers: Schema.Record(Schema.String, Schema.Struct({ noul: Schema.Number })),
});

function decisionsBody(request: GradeRequest) {
  const state = [
    "A student's handwritten work on a math problem. Judge only what the work shows.",
    `Problem: ${request.prompt}`,
    `Correct answer: ${request.answer}`,
  ].join("\n");
  const image = `data:image/png;base64,${Buffer.from(request.png).toString("base64")}`;
  // Questions are keyed by position, so a criterion id never has to suit the model's API.
  const questions = Object.fromEntries(
    request.rubric.map((criterion, index) => [
      `c${index}`,
      { type: "noul", instructions: `Does the student's work show this? ${criterion.description}` },
    ]),
  );
  return {
    model: MODEL,
    state: [state, { type: "image_url", image_url: { url: image } }],
    questions,
  };
}

/** Asks a model, for each rubric criterion, how likely the student's work meets it. */
export class Grader extends Context.Service<
  Grader,
  { readonly ask: (request: GradeRequest) => Effect.Effect<readonly Answer[], GraderError> }
>()("autograder/Grader") {
  /** The real model: one call to OpenRouter's Decisions API per submission. */
  static readonly layerOpenRouter = Layer.effect(
    Grader,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const key = yield* Config.Redacted("OPENROUTER_API_KEY");

      const ask = Effect.fn(function* (request: GradeRequest) {
        const response = yield* HttpClientRequest.post(DECISIONS_URL).pipe(
          HttpClientRequest.bearerToken(key),
          HttpClientRequest.bodyJsonUnsafe(decisionsBody(request)),
          client.execute,
          Effect.mapError(() => new GraderError({ reason: "no response", retryable: true })),
        );
        if (response.status !== 200) {
          // Rate limits and server trouble can pass. Anything else will fail the same way again.
          const retryable = response.status === 429 || response.status >= 500;
          return yield* new GraderError({ reason: `HTTP ${response.status}`, retryable });
        }
        const body = yield* HttpClientResponse.schemaBodyJson(DecisionsResponse)(response).pipe(
          Effect.mapError(() => new GraderError({ reason: "unreadable reply", retryable: true })),
        );
        const answers: Answer[] = [];
        for (const [index, criterion] of request.rubric.entries()) {
          const probability = body.answers[`c${index}`]?.noul;
          if (probability === undefined) {
            return yield* new GraderError({ reason: "missing answer", retryable: true });
          }
          answers.push({ id: criterion.id, probability });
        }
        return answers;
      });

      return Grader.of({ ask });
    }),
  );

  /** The real model over the network. */
  static readonly layerLive = Grader.layerOpenRouter.pipe(Layer.provide(FetchHttpClient.layer));

  /**
   * A stand-in that makes no model call. By default it says every criterion is met; tests pass
   * their own `ask` to force other outcomes.
   */
  static readonly layerFake = (
    ask: (request: GradeRequest) => Effect.Effect<readonly Answer[], GraderError> = (request) =>
      Effect.succeed(request.rubric.map((criterion) => ({ id: criterion.id, probability: 0.9 }))),
  ) => Layer.succeed(Grader, Grader.of({ ask }));
}
