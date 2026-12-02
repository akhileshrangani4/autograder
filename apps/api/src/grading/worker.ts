import type { RubricCriterion } from "@autograder/shared";
import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { Cause, type Duration, Effect, Fiber, Queue, Schedule } from "effect";
import { Changes } from "../data/changes.ts";
import { Db } from "../data/database.ts";
import { ImageStore } from "../data/image-store.ts";
import { assignments, problems, submissions, teachers } from "../data/schema.ts";
import { Grader, GraderError } from "./grader.ts";
import { type Grade, gradeFrom } from "./scoring.ts";

export type WorkerSettings = {
  /** Model calls running at once. */
  readonly inFlight: number;
  /** How long one model call may take. */
  readonly callTimeLimit: Duration.Input;
  /**
   * Extra tries after a failure that could pass. The wait before the first is `retryWait`, and
   * each later wait is twice the one before, so a rate limit has time to clear.
   */
  readonly retries: number;
  readonly retryWait: Duration.Input;
  /** How often the worker looks for work without being woken. */
  readonly lookEvery: Duration.Input;
  /** A submission held this long belongs to a worker that died. It must outlast every retry. */
  readonly staleAfterMs: number;
  /**
   * How long a worker that is told to stop lets the work it holds finish. It must outlast every
   * retry of one submission, and end before the host kills the process (Render allows 30 s).
   */
  readonly stopWaitMs: number;
};

export const defaultSettings: WorkerSettings = {
  inFlight: 100,
  callTimeLimit: "4 seconds",
  retries: 3,
  retryWait: "1 second",
  lookEvery: "5 seconds",
  staleAfterMs: 60_000,
  stopWaitMs: 25_000,
};

type Job = {
  readonly id: string;
  readonly assignmentId: string;
  readonly studentId: string;
  readonly problemId: string;
  readonly claimedAt: Date;
  readonly imageKey: string | null;
  readonly prompt: string;
  readonly answer: string;
  readonly rubric: readonly RubricCriterion[];
  /** True when the class belongs to a load test, so the simulated model grades it. */
  readonly loadTest: boolean;
};

type Outcome = {
  readonly state: "graded" | "failed";
  readonly score: number | null;
  readonly criteria: Grade["criteria"] | null;
  readonly needsReview: boolean;
};

const work = Effect.fn(function* (overrides: Partial<WorkerSettings>) {
  const settings = { ...defaultSettings, ...overrides };
  const db = yield* Db;
  const changes = yield* Changes;
  const images = yield* ImageStore;
  const grader = yield* Grader;

  // Takes up to `limit` waiting submissions. Rows another worker is taking are skipped, not
  // waited on. The transaction ends before any model call, so it never holds a connection.
  const claim = Effect.fn(function* (limit: number) {
    const claimedAt = new Date();
    const ids = yield* db.transaction((tx) =>
      Effect.gen(function* () {
        const waiting = yield* tx
          .select({ id: submissions.id })
          .from(submissions)
          .where(eq(submissions.state, "queued"))
          .orderBy(asc(submissions.createdAt))
          .limit(limit)
          .for("update", { skipLocked: true });
        const ids = waiting.map((row) => row.id);
        if (ids.length === 0) return ids;
        yield* tx
          .update(submissions)
          .set({ state: "grading", claimedAt })
          .where(inArray(submissions.id, ids));
        return ids;
      }),
    );
    if (ids.length === 0) return [];
    const rows = yield* db
      .select({
        id: submissions.id,
        assignmentId: problems.assignmentId,
        studentId: submissions.studentId,
        problemId: submissions.problemId,
        imageKey: submissions.imageKey,
        prompt: problems.prompt,
        answer: problems.answer,
        rubric: problems.rubric,
        loadTest: teachers.loadTest,
      })
      .from(submissions)
      .innerJoin(problems, eq(problems.id, submissions.problemId))
      .innerJoin(assignments, eq(assignments.id, problems.assignmentId))
      .innerJoin(teachers, eq(teachers.id, assignments.teacherId))
      .where(inArray(submissions.id, ids));
    return rows.map((row): Job => ({ ...row, claimedAt }));
  });

  // Saves the outcome only if this worker still holds the claim. If the submission was taken
  // back and given to another worker, this write changes nothing and nobody is told.
  const finish = Effect.fn(function* (job: Job, grade: Grade | undefined) {
    let outcome: Outcome = { state: "failed", score: null, criteria: null, needsReview: false };
    if (grade !== undefined) outcome = { state: "graded", ...grade };
    const saved = yield* db
      .update(submissions)
      .set(outcome)
      .where(
        and(
          eq(submissions.id, job.id),
          eq(submissions.state, "grading"),
          eq(submissions.claimedAt, job.claimedAt),
        ),
      )
      .returning({ id: submissions.id });
    if (saved.length === 0) return;
    yield* changes.announce({
      submissionId: job.id,
      assignmentId: job.assignmentId,
      studentId: job.studentId,
      problemId: job.problemId,
      state: outcome.state,
      score: outcome.score,
      needsReview: outcome.needsReview,
    });
  });

  const timedOut = () => Effect.fail(new GraderError({ reason: "timed out", retryable: true }));

  const grade = (job: Job) =>
    Effect.gen(function* () {
      if (job.imageKey === null) return yield* Effect.die("A queued submission has no image");
      const png = yield* images.get(job.imageKey);
      // Suspended, so that each retry asks the model again.
      const answers = yield* Effect.suspend(() =>
        grader.ask({
          prompt: job.prompt,
          answer: job.answer,
          rubric: job.rubric,
          png,
          loadTest: job.loadTest,
        }),
      ).pipe(
        Effect.timeoutOrElse({ duration: settings.callTimeLimit, orElse: timedOut }),
        Effect.retry(($) =>
          $(Schedule.exponential(settings.retryWait)).pipe(
            Schedule.jittered,
            Schedule.upTo({ times: settings.retries }),
            Schedule.while(({ input }) => input.retryable),
          ),
        ),
      );
      return gradeFrom(job.rubric, answers);
    }).pipe(
      // Any failure ends as `failed`, so the student is told and the teacher can step in. Work
      // that is cut off when the worker stops saves nothing: the claim goes stale and is taken
      // back.
      Effect.catchCauseIf(
        (cause) => !Cause.hasInterruptsOnly(cause),
        (cause) => Effect.logWarning(`Could not grade submission ${job.id}`, cause),
      ),
      // If this save fails, the claim goes stale and the submission is graded again later.
      Effect.flatMap((result) => finish(job, result ?? undefined)),
    );

  // Submissions held by a worker that died go back in line once. The second time they fail,
  // so one submission cannot take workers down forever.
  const takeBackStale = Effect.gen(function* () {
    const cutoff = new Date(Date.now() - settings.staleAfterMs);
    const stale = and(eq(submissions.state, "grading"), lt(submissions.claimedAt, cutoff));
    yield* db
      .update(submissions)
      .set({ state: "failed" })
      .where(and(stale, eq(submissions.requeued, true)));
    yield* db
      .update(submissions)
      .set({ state: "queued", requeued: true })
      .where(and(stale, eq(submissions.requeued, false)));
  });

  // One nudge is enough to make the worker look again, so extra nudges are dropped.
  const nudges = yield* Queue.sliding<void>(1);
  const nudge = Queue.offer(nudges, undefined);

  // Postgres wakes the worker when a submission is saved. The listener is tied to the worker's
  // scope, so a worker that is told to stop waits for it to close and the process can exit.
  yield* changes.follow(() => nudge).pipe(Effect.forkScoped);

  // Waking can be missed, so the worker also looks on a timer, and takes back stale work then.
  yield* takeBackStale.pipe(
    Effect.ignore,
    Effect.andThen(nudge),
    Effect.repeat(Schedule.spaced(settings.lookEvery)),
    Effect.forkScoped,
  );

  let running = 0;
  const held = new Set<Fiber.Fiber<void>>();

  // A worker that is told to stop takes no more work, and gives what it holds time to finish.
  // Without this, a deploy in the middle of a class leaves that work waiting to go stale.
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      const deadline = Date.now() + settings.stopWaitMs;
      while (running > 0 && Date.now() < deadline) yield* Effect.sleep("25 millis");
      yield* Fiber.interruptAll(held);
    }),
  );

  while (true) {
    const free = settings.inFlight - running;
    // Taking work and starting on it cannot be cut in two. A worker told to stop between the
    // two would leave submissions marked as held with nobody grading them.
    const jobs = yield* Effect.uninterruptible(
      Effect.gen(function* () {
        if (free <= 0) return [];
        const taken = yield* claim(free).pipe(
          Effect.tapError((error) => Effect.logWarning("Could not claim submissions", error)),
          Effect.orElseSucceed((): readonly Job[] => []),
        );
        for (const job of taken) {
          running++;
          // Detached, so that stopping the worker does not cut the grading off at once.
          const fiber = yield* grade(job).pipe(
            Effect.ignore,
            Effect.ensuring(Effect.sync(() => running--).pipe(Effect.andThen(nudge))),
            Effect.interruptible,
            Effect.forkDetach,
          );
          held.add(fiber);
          fiber.addObserver(() => held.delete(fiber));
        }
        return taken;
      }),
    );
    // A full claim means more may be waiting, so look again at once.
    if (jobs.length === 0 || jobs.length < free) yield* Queue.take(nudges);
  }
});

/**
 * Grades queued submissions until interrupted, then finishes the ones it holds. Several workers can run at once: each submission
 * is claimed by one of them, and a grade is only saved by the worker that still holds the claim.
 */
export const runWorker = (overrides: Partial<WorkerSettings> = {}) =>
  Effect.scoped(work(overrides));
