import {
  Api,
  type AssignmentId,
  CurrentTeacher,
  type LiveState,
  NothingToGrade,
  pointsOf,
  ScoreTooHigh,
  type SubmissionDetail,
  SubmissionNotFound,
  WritingFailed,
} from "@autograder/shared";
import { and, eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Changes } from "../data/changes.ts";
import { Db } from "../data/database.ts";
import { ImageStore } from "../data/image-store.ts";
import { assignments, problems, students, submissions } from "../data/schema.ts";
import { TeacherAuthLayer } from "./teachers.ts";
import { Writer } from "./writer.ts";

export const ReviewHandlers = HttpApiBuilder.group(
  Api,
  "review",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    const images = yield* ImageStore;
    const changes = yield* Changes;
    const writer = yield* Writer;

    /** The submission, only if it belongs to an assignment of the teacher who is asking. */
    const find = Effect.fn(function* (params: {
      readonly id: AssignmentId;
      readonly submissionId: string;
    }) {
      const teacher = yield* CurrentTeacher;
      const rows = yield* db
        .select({
          submissionId: submissions.id,
          assignmentId: assignments.id,
          studentId: submissions.studentId,
          studentName: students.name,
          problemId: submissions.problemId,
          rubric: problems.rubric,
          prompt: problems.prompt,
          note: submissions.note,
          imageKey: submissions.imageKey,
          state: submissions.state,
          score: submissions.score,
          needsReview: submissions.needsReview,
          overridden: submissions.overridden,
          criteria: submissions.criteria,
        })
        .from(submissions)
        .innerJoin(problems, eq(problems.id, submissions.problemId))
        .innerJoin(assignments, eq(assignments.id, problems.assignmentId))
        .innerJoin(students, eq(students.id, submissions.studentId))
        .where(
          and(
            eq(submissions.id, params.submissionId),
            eq(assignments.id, params.id),
            eq(assignments.teacherId, teacher.id),
          ),
        )
        .pipe(Effect.orDie);
      const found = rows[0];
      if (found === undefined) return yield* new SubmissionNotFound();
      return found;
    });

    type Found = Effect.Success<ReturnType<typeof find>>;

    /** Tells the student and the report where the submission now stands. */
    const announce = (found: Found, state: LiveState, score: number | null) =>
      changes.announce({
        submissionId: found.submissionId,
        assignmentId: found.assignmentId,
        studentId: found.studentId,
        problemId: found.problemId,
        state,
        score,
        needsReview: false,
      });

    /** What the teacher is sent: the submission and its whiteboard image. The rubric travels with the assignment. */
    const detail = Effect.fn(function* (found: Found) {
      let png: string | null = null;
      if (found.imageKey !== null) {
        png = Buffer.from(yield* images.get(found.imageKey)).toString("base64");
      }
      const sent: SubmissionDetail = {
        submissionId: found.submissionId,
        studentName: found.studentName,
        problemId: found.problemId,
        state: found.state,
        score: found.score,
        needsReview: found.needsReview,
        overridden: found.overridden,
        criteria: found.criteria,
        png,
      };
      return sent;
    });

    return handlers.handleAll({
      open: Effect.fn(function* ({ params }) {
        const found = yield* find(params);
        return yield* detail(found);
      }),

      score: Effect.fn(function* ({ params, payload }) {
        const found = yield* find(params);
        if (payload.score > pointsOf(found.rubric)) return yield* new ScoreTooHigh();
        // A worker still grading this finds the state changed and drops its own result.
        const graded = {
          state: "graded" as const,
          score: payload.score,
          needsReview: false,
          overridden: true,
        };
        yield* db
          .update(submissions)
          .set(graded)
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        yield* announce(found, "graded", payload.score);
        return yield* detail({ ...found, ...graded });
      }),

      note: Effect.fn(function* ({ params }) {
        const found = yield* find(params);
        if (found.note !== null) return { note: found.note };
        if (found.imageKey === null) return yield* new NothingToGrade();
        const png = yield* images.get(found.imageKey);
        const note = yield* writer
          .note({ prompt: found.prompt, png })
          .pipe(Effect.mapError(() => new WritingFailed()));
        // Kept, so the model is asked once for each piece of work.
        yield* db
          .update(submissions)
          .set({ note })
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        return { note };
      }),

      regrade: Effect.fn(function* ({ params }) {
        const found = yield* find(params);
        if (found.imageKey === null) return yield* new NothingToGrade();
        // Back in line as if just handed in. A worker still holding it drops its own result.
        const queued = {
          state: "queued" as const,
          score: null,
          criteria: null,
          needsReview: false,
          overridden: false,
        };
        yield* db
          .update(submissions)
          .set({ ...queued, claimedAt: null, requeued: false })
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        yield* announce(found, "queued", null);
        return yield* detail({ ...found, ...queued });
      }),

      reset: Effect.fn(function* ({ params }) {
        const found = yield* find(params);
        yield* db
          .delete(submissions)
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        yield* announce(found, "reset", null);
        // The attempt is already gone. An image that will not delete is only left behind.
        if (found.imageKey !== null) yield* Effect.exit(images.remove(found.imageKey));
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
