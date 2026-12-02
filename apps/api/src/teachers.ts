import { Api, CurrentTeacher, TeacherAuth, TeacherId, Unauthorized } from "@autograder/shared";
import { Effect, Layer, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { hashTeacherToken, newTeacherToken } from "./teacher-token.ts";

export const TeacherAuthLayer = Layer.effect(
  TeacherAuth,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return TeacherAuth.of({
      bearer: Effect.fn(function* (httpEffect, { credential }) {
        const hash = hashTeacherToken(Redacted.value(credential));
        const rows = yield* sql<{ id: string }>`
          SELECT id FROM teachers WHERE link_token_hash = ${hash}
        `.pipe(Effect.orDie);
        const teacher = rows[0];
        if (teacher === undefined) return yield* new Unauthorized();
        return yield* Effect.provideService(httpEffect, CurrentTeacher, {
          id: TeacherId.make(teacher.id),
        });
      }),
    });
  }),
);

export const TeachersHandlers = HttpApiBuilder.group(
  Api,
  "teachers",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;
    return handlers.handleAll({
      create: Effect.fn(function* () {
        const token = newTeacherToken();
        yield* sql`
          INSERT INTO teachers (link_token_hash) VALUES (${hashTeacherToken(token)})
        `.pipe(Effect.orDie);
        return { token };
      }),
      me: () => CurrentTeacher,
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
