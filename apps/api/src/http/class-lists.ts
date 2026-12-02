import { Api, ClassListId, CurrentTeacher } from "@autograder/shared";
import { desc, eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "../data/database.ts";
import { classLists } from "../data/schema.ts";
import { TeacherAuthLayer } from "./teachers.ts";

const columns = { id: classLists.id, name: classLists.name, names: classLists.names };

export const ClassListsHandlers = HttpApiBuilder.group(
  Api,
  "classLists",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    return handlers.handleAll({
      create: Effect.fn(function* ({ payload }) {
        const teacher = yield* CurrentTeacher;
        const inserted = yield* db
          .insert(classLists)
          .values({ teacherId: teacher.id, name: payload.name, names: payload.names })
          .returning(columns)
          .pipe(Effect.orDie);
        const row = inserted[0];
        if (row === undefined) return yield* Effect.die("INSERT returned no row");
        return { ...row, id: ClassListId.make(row.id) };
      }),
      list: Effect.fn(function* () {
        const teacher = yield* CurrentTeacher;
        const rows = yield* db
          .select(columns)
          .from(classLists)
          .where(eq(classLists.teacherId, teacher.id))
          .orderBy(desc(classLists.createdAt))
          .pipe(Effect.orDie);
        return rows.map((row) => ({ ...row, id: ClassListId.make(row.id) }));
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
