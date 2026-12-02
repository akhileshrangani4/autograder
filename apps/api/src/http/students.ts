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
import { Effect, Layer, Redacted, Schema, Stream } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Changes } from "../data/changes.ts";
import { Db } from "../data/database.ts";
import { ImageStore } from "../data/image-store.ts";
import { LiveUpdates } from "../data/live.ts";
import { assignments, drafts, problems, students, submissions } from "../data/schema.ts";

const isStudentId = Schema.is(StudentId);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

export const StudentAuthLayer = Layer.effect(
  StudentAuth,
  Effect.gen(function* () {
    const db = yield* Db;
    return StudentAuth.of({
      bearer: Effect.fn(function* (httpEffect, { credential }) {
        const id = Redacted.value(credential);
        if (!isStudentId(id)) return yield* new Unauthorized();
        const rows = yield* db
          .select({ name: students.name, assignmentId: students.assignmentId })
          .from(students)
          .where(eq(students.id, id))
          .pipe(Effect.orDie);
        const student = rows[0];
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

    /** Fails unless the problem belongs to the student's own assignment. */
    const requireProblem = Effect.fn(function* (assignmentId: string, problemId: string) {
      const owned = yield* db
        .select({ id: problems.id })
        .from(problems)
        .where(and(eq(problems.id, problemId), eq(problems.assignmentId, assignmentId)))
        .pipe(Effect.orDie);
      if (owned.length === 0) return yield* new ProblemNotFound();
    });

    return handlers.handleAll({
      drafts: Effect.fn(function* () {
        const student = yield* CurrentStudent;
        return yield* db
          .select({ problemId: drafts.problemId, marks: drafts.marks })
          .from(drafts)
          .where(eq(drafts.studentId, student.id))
          .pipe(Effect.orDie);
      }),

      saveDraft: Effect.fn(function* ({ params, payload }) {
        const student = yield* CurrentStudent;
        yield* requireProblem(student.assignmentId, params.problemId);
        yield* db
          .insert(drafts)
          .values({ studentId: student.id, problemId: params.problemId, marks: payload.marks })
          .onConflictDoUpdate({
            target: [drafts.studentId, drafts.problemId],
            set: { marks: payload.marks, updatedAt: new Date() },
          })
          .pipe(Effect.orDie);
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
