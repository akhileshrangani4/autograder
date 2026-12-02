import { eq, type SQL } from "drizzle-orm";
import { Context, Effect, Layer, PubSub, Stream } from "effect";
import { Changes, type SubmissionChange } from "./changes.ts";
import { Db } from "./database.ts";
import { problems, submissions } from "./schema.ts";

/**
 * Submission changes for the held-open connections. Every stream starts with how things stand
 * now and then carries each change as it happens, so a browser that reconnects misses nothing.
 */
export class LiveUpdates extends Context.Service<
  LiveUpdates,
  {
    readonly forStudent: (studentId: string) => Stream.Stream<SubmissionChange>;
    readonly forAssignment: (assignmentId: string) => Stream.Stream<SubmissionChange>;
    /**
     * Fires once at the start, and again when who is in the assignment's class changes. A class
     * that joins all at once fires a few times, not once for each student.
     */
    readonly rosterChanges: (assignmentId: string) => Stream.Stream<void>;
  }
>()("autograder/LiveUpdates") {
  static readonly layer = Layer.effect(
    LiveUpdates,
    Effect.gen(function* () {
      const db = yield* Db;
      const changes = yield* Changes;
      // A browser that reads too slowly loses its oldest changes instead of holding memory.
      const hub = yield* PubSub.sliding<SubmissionChange>(4096);
      yield* changes.follow((change) => PubSub.publish(hub, change)).pipe(Effect.forkScoped);
      const rosters = yield* PubSub.sliding<string>(4096);
      yield* changes.followRoster((id) => PubSub.publish(rosters, id)).pipe(Effect.forkScoped);

      const current = (where: SQL) =>
        db
          .select({
            submissionId: submissions.id,
            assignmentId: problems.assignmentId,
            studentId: submissions.studentId,
            problemId: submissions.problemId,
            state: submissions.state,
            score: submissions.score,
            needsReview: submissions.needsReview,
          })
          .from(submissions)
          .innerJoin(problems, eq(problems.id, submissions.problemId))
          .where(where)
          .pipe(Effect.orDie);

      // Listening starts before the current state is read, so no change falls between the two.
      const since = (where: SQL, keep: (change: SubmissionChange) => boolean) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const heard = yield* PubSub.subscribe(hub);
            const now = yield* current(where);
            return Stream.fromIterable(now).pipe(
              Stream.concat(Stream.fromSubscription(heard).pipe(Stream.filter(keep))),
            );
          }),
        );

      return LiveUpdates.of({
        forStudent: (studentId) =>
          since(eq(submissions.studentId, studentId), (change) => change.studentId === studentId),
        forAssignment: (assignmentId) =>
          since(
            eq(problems.assignmentId, assignmentId),
            (change) => change.assignmentId === assignmentId,
          ),
        // Listening starts before the first reading, so no change falls between the two.
        rosterChanges: (assignmentId) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const heard = yield* PubSub.subscribe(rosters);
              const later = Stream.fromSubscription(heard).pipe(
                Stream.filter((id) => id === assignmentId),
                Stream.debounce("150 millis"),
                Stream.map(() => undefined),
              );
              return Stream.concat(Stream.make(undefined), later);
            }),
          ),
      });
    }),
  );
}
