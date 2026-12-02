import {
  Api,
  type AssignmentId,
  CurrentTeacher,
  NothingToGrade,
  ScoreTooHigh,
  type SubmissionDetail,
  SubmissionNotFound,
  type TeacherId,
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

/** What the teacher is sent about a submission. The rubric travels with the assignment. */
function detail(found: Omit<SubmissionDetail, "png">, png: string | null): SubmissionDetail {
  return {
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
}

export const ReviewHandlers = HttpApiBuilder.group(
  Api,
  "review",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    const images = yield* ImageStore;
    const changes = yield* Changes;
    const writer = yield* Writer;

    /** The submission, only if it belongs to one of this teacher's assignments. */
    const find = Effect.fn(function* (
      teacherId: TeacherId,
      id: AssignmentId,
      submissionId: string,
    ) {
      const rows = yield* db
        .select({
          submissionId: submissions.id,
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
            eq(submissions.id, submissionId),
            eq(assignments.id, id),
            eq(assignments.teacherId, teacherId),
          ),
        )
        .pipe(Effect.orDie);
      const found = rows[0];
      if (found === undefined) return yield* new SubmissionNotFound();
      return found;
    });

    /** The whiteboard image as base64, or null for a blank submission. */
    const pngOf = Effect.fn(function* (imageKey: string | null) {
      if (imageKey === null) return null;
      return Buffer.from(yield* images.get(imageKey)).toString("base64");
    });

    return handlers.handleAll({
      open: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        const found = yield* find(teacher.id, params.id, params.submissionId);
        return detail(found, yield* pngOf(found.imageKey));
      }),

      score: Effect.fn(function* ({ params, payload }) {
        const teacher = yield* CurrentTeacher;
        const found = yield* find(teacher.id, params.id, params.submissionId);
        const worth = found.rubric.reduce((sum, criterion) => sum + criterion.points, 0);
        if (payload.score > worth) return yield* new ScoreTooHigh();
        // A worker still grading this finds the state changed and drops its own result.
        yield* db
          .update(submissions)
          .set({ state: "graded", score: payload.score, needsReview: false, overridden: true })
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        yield* changes.announce({
          submissionId: found.submissionId,
          assignmentId: params.id,
          studentId: found.studentId,
          problemId: found.problemId,
          state: "graded",
          score: payload.score,
          needsReview: false,
        });
        const scored = {
          ...found,
          state: "graded" as const,
          score: payload.score,
          needsReview: false,
          overridden: true,
        };
        return detail(scored, yield* pngOf(found.imageKey));
      }),

      note: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        const found = yield* find(teacher.id, params.id, params.submissionId);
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
        const teacher = yield* CurrentTeacher;
        const found = yield* find(teacher.id, params.id, params.submissionId);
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
        yield* changes.announce({
          submissionId: found.submissionId,
          assignmentId: params.id,
          studentId: found.studentId,
          problemId: found.problemId,
          state: "queued",
          score: null,
          needsReview: false,
        });
        return detail({ ...found, ...queued }, yield* pngOf(found.imageKey));
      }),

      reset: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        const found = yield* find(teacher.id, params.id, params.submissionId);
        yield* db
          .delete(submissions)
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        yield* changes.announce({
          submissionId: found.submissionId,
          assignmentId: params.id,
          studentId: found.studentId,
          problemId: found.problemId,
          state: "reset",
          score: null,
          needsReview: false,
        });
        // The attempt is already gone. An image that will not delete is only left behind.
        if (found.imageKey !== null) yield* Effect.exit(images.remove(found.imageKey));
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
