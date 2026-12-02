import {
  Api,
  type AssignmentDraft,
  AssignmentId,
  AssignmentNotFound,
  CurrentTeacher,
  type TeacherId,
} from "@autograder/shared";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "./database.ts";
import { assignments, problems } from "./schema.ts";
import { TeacherAuthLayer } from "./teachers.ts";

/** The rows for an assignment's problems. Each rubric line gets a fresh id. */
function problemRows(assignmentId: string, draft: AssignmentDraft) {
  return draft.problems.map((problem, position) => ({
    assignmentId,
    position,
    prompt: problem.prompt,
    answer: problem.answer,
    rubric: problem.rubric.map((criterion) => ({ id: crypto.randomUUID(), ...criterion })),
  }));
}

export const AssignmentsHandlers = HttpApiBuilder.group(
  Api,
  "assignments",
  Effect.fn(function* (handlers) {
    const db = yield* Db;

    const load = Effect.fn(function* (teacherId: TeacherId, id: AssignmentId) {
      const owned = yield* db
        .select({ id: assignments.id, title: assignments.title })
        .from(assignments)
        .where(and(eq(assignments.id, id), eq(assignments.teacherId, teacherId)))
        .pipe(Effect.orDie);
      const assignment = owned[0];
      if (assignment === undefined) return yield* new AssignmentNotFound();
      const rows = yield* db
        .select({
          id: problems.id,
          prompt: problems.prompt,
          answer: problems.answer,
          rubric: problems.rubric,
        })
        .from(problems)
        .where(eq(problems.assignmentId, id))
        .orderBy(asc(problems.position))
        .pipe(Effect.orDie);
      return { id, title: assignment.title, problems: rows };
    });

    return handlers.handleAll({
      create: Effect.fn(function* ({ payload }) {
        const teacher = yield* CurrentTeacher;
        const id = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const inserted = yield* tx
                .insert(assignments)
                .values({ teacherId: teacher.id, title: payload.title })
                .returning({ id: assignments.id });
              const row = inserted[0];
              if (row === undefined) return yield* Effect.die("INSERT returned no row");
              yield* tx.insert(problems).values(problemRows(row.id, payload));
              return AssignmentId.make(row.id);
            }),
          )
          .pipe(Effect.orDie);
        return yield* load(teacher.id, id).pipe(Effect.orDie);
      }),

      list: Effect.fn(function* () {
        const teacher = yield* CurrentTeacher;
        const rows = yield* db
          .select({
            id: assignments.id,
            title: assignments.title,
            problemCount: count(problems.id),
          })
          .from(assignments)
          .leftJoin(problems, eq(problems.assignmentId, assignments.id))
          .where(eq(assignments.teacherId, teacher.id))
          .groupBy(assignments.id)
          .orderBy(desc(assignments.createdAt))
          .pipe(Effect.orDie);
        return rows.map((row) => ({ ...row, id: AssignmentId.make(row.id) }));
      }),

      get: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        return yield* load(teacher.id, params.id);
      }),

      replace: Effect.fn(function* ({ params, payload }) {
        const teacher = yield* CurrentTeacher;
        const updated = yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const rows = yield* tx
                .update(assignments)
                .set({ title: payload.title, updatedAt: new Date() })
                .where(and(eq(assignments.id, params.id), eq(assignments.teacherId, teacher.id)))
                .returning({ id: assignments.id });
              if (rows.length === 0) return false;
              yield* tx.delete(problems).where(eq(problems.assignmentId, params.id));
              yield* tx.insert(problems).values(problemRows(params.id, payload));
              return true;
            }),
          )
          .pipe(Effect.orDie);
        if (!updated) return yield* new AssignmentNotFound();
        return yield* load(teacher.id, params.id);
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
