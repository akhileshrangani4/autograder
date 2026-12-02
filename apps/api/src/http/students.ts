import {
  Api,
  CurrentStudent,
  InvalidImage,
  ProblemNotFound,
  pointsOf,
  StudentAuth,
  StudentId,
  Unauthorized,
} from "@autograder/shared";
import { and, asc, eq } from "drizzle-orm";
import { Cache, Duration, Effect, Exit, Layer, Redacted, Schema, Stream } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Changes } from "../data/changes.ts";
import { Db } from "../data/database.ts";
import { ImageStore } from "../data/image-store.ts";
import { LiveUpdates } from "../data/live.ts";
import { assignments, drafts, problems, students, submissions } from "../data/schema.ts";

const isStudentId = Schema.is(StudentId);

// A student's name and assignment never change, and a draft is saved every few seconds, so both
// answers are remembered in memory instead of being read from the database on every request.
const REMEMBERED = 20_000;
const REMEMBER_FOR = Duration.minutes(10);

/** Keeps a found answer, and asks again next time for one that was not found. */
function keepIfFound<A>(found: (value: A) => boolean) {
  return (exit: Exit.Exit<A>) => {
    if (Exit.isSuccess(exit) && found(exit.value)) return REMEMBER_FOR;
    return Duration.zero;
  };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

export const StudentAuthLayer = Layer.effect(
  StudentAuth,
  Effect.gen(function* () {
    const db = yield* Db;
    const known = yield* Cache.makeWith(
      (id: StudentId) =>
        db
          .select({ name: students.name, assignmentId: students.assignmentId })
          .from(students)
          .where(eq(students.id, id))
          .pipe(
            Effect.map((rows) => rows[0]),
            Effect.orDie,
          ),
      { capacity: REMEMBERED, timeToLive: keepIfFound((student) => student !== undefined) },
    );
    return StudentAuth.of({
      bearer: Effect.fn(function* (httpEffect, { credential }) {
        const id = Redacted.value(credential);
        if (!isStudentId(id)) return yield* new Unauthorized();
        const student = yield* Cache.get(known, id);
        if (student === undefined) return yield* new Unauthorized();
        return yield* Effect.provideService(httpEffect, CurrentStudent, { id, ...student });
      }),
    });
  }),
);

export const StudentHandlers = HttpApiBuilder.group(
  Api,
  "student",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    const images = yield* ImageStore;
    const changes = yield* Changes;
    const live = yield* LiveUpdates;

    const findSubmission = (studentId: string, problemId: string) =>
      db
        .select({ submissionId: submissions.id, state: submissions.state })
        .from(submissions)
        .where(and(eq(submissions.studentId, studentId), eq(submissions.problemId, problemId)))
        .pipe(Effect.orDie);

    const ownsProblem = (assignmentId: string, problemId: string) =>
      db
        .select({ id: problems.id })
        .from(problems)
        .where(and(eq(problems.id, problemId), eq(problems.assignmentId, assignmentId)))
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    // Only a yes is remembered. A teacher can replace the problems until the first submission,
    // so a remembered yes can be out of date, and `saveDraft` checks again when its write fails.
    const owned = yield* Cache.makeWith(
      (key: string) => {
        const [assignmentId = "", problemId = ""] = key.split("/");
        return ownsProblem(assignmentId, problemId);
      },
      { capacity: REMEMBERED, timeToLive: keepIfFound((yes: boolean) => yes) },
    );

    /** Fails unless the problem belongs to the student's own assignment. */
    const requireProblem = Effect.fn(function* (assignmentId: string, problemId: string) {
      const yes = yield* Cache.get(owned, `${assignmentId}/${problemId}`);
      if (!yes) return yield* new ProblemNotFound();
    });

    return handlers.handleAll({
      drafts: Effect.fn(function* () {
        const student = yield* CurrentStudent;
        const rows = yield* db
          .select({ problemId: drafts.problemId, marks: drafts.marks, at: drafts.updatedAt })
          .from(drafts)
          .where(eq(drafts.studentId, student.id))
          .pipe(Effect.orDie);
        return rows.map(({ at, ...draft }) => ({ ...draft, savedAt: at.getTime() }));
      }),

      saveDraft: Effect.fn(function* ({ params, payload }) {
        const student = yield* CurrentStudent;
        yield* requireProblem(student.assignmentId, params.problemId);
        const write = db
          .insert(drafts)
          .values({ studentId: student.id, problemId: params.problemId, marks: payload.marks })
          .onConflictDoUpdate({
            target: [drafts.studentId, drafts.problemId],
            set: { marks: payload.marks, updatedAt: new Date() },
          })
          .returning({ at: drafts.updatedAt });
        const saved = yield* write.pipe(
          // The write fails when the problem is gone. Ask the database, and answer as it says.
          Effect.catch(() =>
            Effect.gen(function* () {
              yield* Cache.invalidate(owned, `${student.assignmentId}/${params.problemId}`);
              yield* requireProblem(student.assignmentId, params.problemId);
              return yield* write.pipe(Effect.orDie);
            }),
          ),
        );
        const row = saved[0];
        if (row === undefined) return yield* Effect.die("Draft missing after save");
        return { savedAt: row.at.getTime() };
      }),

      submit: Effect.fn(function* ({ params, payload }) {
        const student = yield* CurrentStudent;
        yield* requireProblem(student.assignmentId, params.problemId);

        const earlier = (yield* findSubmission(student.id, params.problemId))[0];
        if (earlier !== undefined) return earlier;

        const id = crypto.randomUUID();
        let imageKey: string | null = null;
        if (!payload.blank) {
          const bytes = Buffer.from(payload.png, "base64");
          if (!isPng(bytes)) return yield* new InvalidImage();
          imageKey = `${id}.png`;
          // The image is stored first, so a saved submission always has its image.
          yield* images.put(imageKey, bytes);
        }

        // A blank submission scores zero at once and never reaches the model.
        let state: "queued" | "graded" = "queued";
        let score: number | null = null;
        if (payload.blank) {
          state = "graded";
          score = 0;
        }
        const inserted = yield* db
          .insert(submissions)
          .values({
            id,
            studentId: student.id,
            problemId: params.problemId,
            imageKey,
            state,
            score,
          })
          .onConflictDoNothing()
          .returning({ submissionId: submissions.id, state: submissions.state })
          .pipe(Effect.orDie);
        const saved = inserted[0];
        if (saved !== undefined) {
          // Wakes the worker, and puts the new submission on the teacher's report.
          yield* changes.announce({
            submissionId: id,
            assignmentId: student.assignmentId,
            studentId: student.id,
            problemId: params.problemId,
            state,
            score,
            needsReview: false,
          });
          return saved;
        }

        // Another request for the same problem won the race. Keep theirs and drop this image.
        if (imageKey !== null) yield* images.remove(imageKey);
        const winner = (yield* findSubmission(student.id, params.problemId))[0];
        if (winner === undefined) return yield* Effect.die("Submission missing after conflict");
        return winner;
      }),

      scores: Effect.fn(function* () {
        const student = yield* CurrentStudent;
        // Only the score leaves here: never the rubric breakdown or the review flag.
        return live.forStudent(student.id).pipe(
          Stream.map((change) => ({
            problemId: change.problemId,
            state: change.state,
            score: change.score,
          })),
        );
      }),

      assignment: Effect.fn(function* () {
        const student = yield* CurrentStudent;
        const owned = yield* db
          .select({ title: assignments.title })
          .from(assignments)
          .where(eq(assignments.id, student.assignmentId))
          .pipe(Effect.orDie);
        // The answer is never selected, and of the rubric only its total leaves this function.
        const rows = yield* db
          .select({ id: problems.id, prompt: problems.prompt, rubric: problems.rubric })
          .from(problems)
          .where(eq(problems.assignmentId, student.assignmentId))
          .orderBy(asc(problems.position))
          .pipe(Effect.orDie);
        return {
          title: owned[0]?.title ?? "",
          studentName: student.name,
          problems: rows.map((row) => ({
            id: row.id,
            prompt: row.prompt,
            points: pointsOf(row.rubric),
          })),
        };
      }),
    });
  }),
).pipe(Layer.provide(StudentAuthLayer));
