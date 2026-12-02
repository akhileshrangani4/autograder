import { LiveState } from "@autograder/shared";
import { PgClient } from "@effect/sql-pg";
import { Context, Effect, Layer, Option, Queue, Schedule, Schema } from "effect";
import { ClientLayer } from "./database.ts";

const CHANNEL = "submission_changed";
const ROSTER_CHANNEL = "roster_changed";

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

/** Carries submission and roster changes between processes, over Postgres NOTIFY. */
export class Changes extends Context.Service<
  Changes,
  {
    /** Never fails. A change that is not heard is still in the database for the next reader. */
    readonly announce: (change: SubmissionChange) => Effect.Effect<void>;
    /** Runs `onChange` for every change, until interrupted. Listens again if the line drops. */
    readonly follow: (
      onChange: (change: SubmissionChange) => Effect.Effect<void>,
    ) => Effect.Effect<void>;
    /** Says that who is in an assignment's class changed. Never fails. */
    readonly announceRoster: (assignmentId: string) => Effect.Effect<void>;
    /** Runs `onChange` with the assignment's id for every roster change, until interrupted. */
    readonly followRoster: (
      onChange: (assignmentId: string) => Effect.Effect<void>,
    ) => Effect.Effect<void>;
  }
>()("autograder/Changes") {
  static readonly layer = Layer.effect(
    Changes,
    Effect.gen(function* () {
      const pg = yield* PgClient.PgClient;
      // Listens again if the line drops.
      const listen = (channel: string, onPayload: (payload: string) => Effect.Effect<void>) =>
        Effect.scoped(
          Effect.gen(function* () {
            const heard = yield* pg.listen(channel);
            yield* Queue.take(heard).pipe(
              Effect.flatMap((notification) => onPayload(notification.payload)),
              Effect.forever,
            );
          }),
        ).pipe(Effect.ignore, Effect.repeat(Schedule.spaced("5 seconds")), Effect.asVoid);
      return Changes.of({
        announce: (change) => pg.notify(CHANNEL, JSON.stringify(change)).pipe(Effect.ignore),
        follow: (onChange) =>
          listen(CHANNEL, (payload) => {
            const change = decode(payload);
            if (Option.isNone(change)) return Effect.void;
            return onChange(change.value);
          }),
        announceRoster: (assignmentId) =>
          pg.notify(ROSTER_CHANNEL, assignmentId).pipe(Effect.ignore),
        followRoster: (onChange) => listen(ROSTER_CHANNEL, onChange),
      });
    }),
  ).pipe(Layer.provide(ClientLayer));
}
