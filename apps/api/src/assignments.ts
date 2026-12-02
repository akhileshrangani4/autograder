import {
  Api,
  Assignment,
  type AssignmentDraft,
  type AssignmentId,
  AssignmentNotFound,
  AssignmentSummary,
  CurrentTeacher,
  type TeacherId,
} from "@autograder/shared";
import { Effect, Layer, Option, Schema } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient, SqlSchema } from "effect/sql";
import { TeacherAuthLayer } from "./teachers.ts";

const Owned = Schema.Struct({ teacherId: Schema.String, id: Schema.String });

export const AssignmentsHandlers = HttpApiBuilder.group(
  Api,
  "assignments",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;

    const findOwned = SqlSchema.findOneOption({
      Request: Owned,
      Result: Assignment,
      execute: ({ teacherId, id }) => sql`
        SELECT a.id, a.title, coalesce(
          (SELECT json_agg(
            json_build_object('id', p.id, 'prompt', p.prompt, 'answer', p.answer, 'rubric', p.rubric)
            ORDER BY p.position)
          FROM problems p WHERE p.assignment_id = a.id),
          '[]'::json) AS problems
        FROM assignments a
        WHERE a.id = ${id} AND a.teacher_id = ${teacherId}
      `,
    });

    const listOwned = SqlSchema.findAll({
      Request: Schema.String,
      Result: AssignmentSummary,
      execute: (teacherId) => sql`
        SELECT a.id, a.title,
          (SELECT count(*)::int FROM problems p WHERE p.assignment_id = a.id) AS "problemCount"
        FROM assignments a
        WHERE a.teacher_id = ${teacherId}
        ORDER BY a.created_at DESC
      `,
    });

    const load = (teacherId: TeacherId, id: AssignmentId) =>
      findOwned({ teacherId, id }).pipe(
        Effect.orDie,
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new AssignmentNotFound()),
            onSome: (assignment) => Effect.succeed(assignment),
          }),
        ),
      );

    // Replaces every problem of an assignment. Each rubric line gets a fresh id.
    const writeProblems = (id: string, draft: AssignmentDraft) =>
      Effect.gen(function* () {
        yield* sql`DELETE FROM problems WHERE assignment_id = ${id}`;
        // At most 20 rows, so one INSERT each is fine.
        yield* Effect.forEach(draft.problems, (problem, position) => {
          const rubric = problem.rubric.map((criterion) => ({
            id: crypto.randomUUID(),
            ...criterion,
          }));
          return sql`
            INSERT INTO problems (assignment_id, position, prompt, answer, rubric)
            VALUES (${id}, ${position}, ${problem.prompt}, ${problem.answer},
              ${JSON.stringify(rubric)}::jsonb)
          `;
        });
      });

    return handlers.handleAll({
      create: Effect.fn(function* ({ payload }) {
        const teacher = yield* CurrentTeacher;
        const id = yield* Effect.gen(function* () {
          const inserted = yield* sql<{ id: AssignmentId }>`
            INSERT INTO assignments (teacher_id, title)
            VALUES (${teacher.id}, ${payload.title}) RETURNING id
          `;
          const row = inserted[0];
          if (row === undefined) return yield* Effect.die("INSERT returned no row");
          yield* writeProblems(row.id, payload);
          return row.id;
        }).pipe(sql.withTransaction, Effect.orDie);
        return yield* load(teacher.id, id).pipe(Effect.orDie);
      }),

      list: Effect.fn(function* () {
        const teacher = yield* CurrentTeacher;
        return yield* listOwned(teacher.id).pipe(Effect.orDie);
      }),

      get: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        return yield* load(teacher.id, params.id);
      }),

      replace: Effect.fn(function* ({ params, payload }) {
        const teacher = yield* CurrentTeacher;
        const updated = yield* Effect.gen(function* () {
          const rows = yield* sql`
            UPDATE assignments SET title = ${payload.title}, updated_at = now()
            WHERE id = ${params.id} AND teacher_id = ${teacher.id} RETURNING id
          `;
          if (rows.length === 0) return false;
          yield* writeProblems(params.id, payload);
          return true;
        }).pipe(sql.withTransaction, Effect.orDie);
        if (!updated) return yield* new AssignmentNotFound();
        return yield* load(teacher.id, params.id);
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
