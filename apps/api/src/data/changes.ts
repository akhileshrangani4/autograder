import { LiveState } from "@autograder/shared";
import { PgClient } from "@effect/sql-pg";
import { Context, Effect, Layer, Option, Queue, Schedule, Schema } from "effect";
import { ClientLayer } from "./database.ts";

const CHANNEL = "submission_changed";

/** A submission was saved, graded, or cleared by the teacher. Sent between the API and the workers. */
export const SubmissionChange = Schema.Struct({
  submissionId: Schema.String,
  assignmentId: Schema.String,
  studentId: Schema.String,
  problemId: Schema.String,
  state: LiveState,
  score: Schema.NullOr(Schema.Number),
  needsReview: Schema.Boolean,
});
export type SubmissionChange = typeof SubmissionChange.Type;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(SubmissionChange));

/** Carries submission changes between processes, over Postgres NOTIFY. */
export class Changes extends Context.Service<
  Changes,
  {
    /** Never fails. A change that is not heard is still in the database for the next reader. */
    readonly announce: (change: SubmissionChange) => Effect.Effect<void>;
    /** Runs `onChange` for every change, until interrupted. Listens again if the line drops. */
    readonly follow: (
      onChange: (change: SubmissionChange) => Effect.Effect<void>,
    ) => Effect.Effect<void>;
  }
>()("autograder/Changes") {
  static readonly layer = Layer.effect(
    Changes,
    Effect.gen(function* () {
      const pg = yield* PgClient.PgClient;
      return Changes.of({
        announce: (change) => pg.notify(CHANNEL, JSON.stringify(change)).pipe(Effect.ignore),
        follow: (onChange) =>
          Effect.scoped(
            Effect.gen(function* () {
              const heard = yield* pg.listen(CHANNEL);
              yield* Queue.take(heard).pipe(
                Effect.flatMap((notification) => {
                  const change = decode(notification.payload);
                  if (Option.isNone(change)) return Effect.void;
                  return onChange(change.value);
                }),
                Effect.forever,
              );
            }),
          ).pipe(Effect.ignore, Effect.repeat(Schedule.spaced("5 seconds")), Effect.asVoid),
      });
    }),
  ).pipe(Layer.provide(ClientLayer));
}
