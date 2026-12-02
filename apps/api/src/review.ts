import {
  Api,
  type AssignmentId,
  CurrentTeacher,
  ScoreTooHigh,
  type SubmissionDetail,
  SubmissionNotFound,
  type TeacherId,
} from "@autograder/shared";
import { and, eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Changes } from "./changes.ts";
import { Db } from "./database.ts";
import { ImageStore } from "./image-store.ts";
import { assignments, problems, students, submissions } from "./schema.ts";
import { TeacherAuthLayer } from "./teachers.ts";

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

      reset: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        const found = yield* find(teacher.id, params.id, params.submissionId);
        yield* db
          .delete(submissions)
          .where(eq(submissions.id, found.submissionId))
          .pipe(Effect.orDie);
        if (found.imageKey !== null) yield* images.remove(found.imageKey);
        yield* changes.announce({
          submissionId: found.submissionId,
          assignmentId: params.id,
          studentId: found.studentId,
          problemId: found.problemId,
          state: "reset",
          score: null,
          needsReview: false,
        });
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
