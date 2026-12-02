import { Api, CurrentTeacher, TeacherAuth, TeacherId, Unauthorized } from "@autograder/shared";
import { eq } from "drizzle-orm";
import { Effect, Layer, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "../data/database.ts";
import { teachers } from "../data/schema.ts";
import { hashTeacherToken, newTeacherToken } from "./teacher-token.ts";

export const TeacherAuthLayer = Layer.effect(
  TeacherAuth,
  Effect.gen(function* () {
    const db = yield* Db;
    return TeacherAuth.of({
      bearer: Effect.fn(function* (httpEffect, { credential }) {
        const hash = hashTeacherToken(Redacted.value(credential));
        const rows = yield* db
          .select({ id: teachers.id })
          .from(teachers)
          .where(eq(teachers.linkTokenHash, hash))
          .pipe(Effect.orDie);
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
    const db = yield* Db;
    return handlers.handleAll({
      create: Effect.fn(function* () {
        const token = newTeacherToken();
        yield* db
          .insert(teachers)
          .values({ linkTokenHash: hashTeacherToken(token) })
          .pipe(Effect.orDie);
        return { token };
      }),
      me: () => CurrentTeacher,
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
