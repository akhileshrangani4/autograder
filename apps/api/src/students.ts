import {
  Api,
  ClassFull,
  CurrentStudent,
  JoinCodeNotFound,
  MAX_STUDENTS,
  NameInUse,
  NotOnList,
  StudentAuth,
  StudentId,
  Unauthorized,
} from "@autograder/shared";
import { and, asc, count, eq } from "drizzle-orm";
import { Effect, Layer, Redacted, Schema } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "./database.ts";
import { assignments, problems, students } from "./schema.ts";

const isStudentId = Schema.is(StudentId);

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

export const JoinHandlers = HttpApiBuilder.group(
  Api,
  "join",
  Effect.fn(function* (handlers) {
    const db = yield* Db;

    const findByCode = Effect.fn(function* (code: string) {
      const rows = yield* db
        .select({ id: assignments.id, title: assignments.title, joinMode: assignments.joinMode })
        .from(assignments)
        .where(eq(assignments.joinCode, code))
        .pipe(Effect.orDie);
      const assignment = rows[0];
      if (assignment === undefined || assignment.joinMode === null) {
        return yield* new JoinCodeNotFound();
      }
      return { ...assignment, joinMode: assignment.joinMode };
    });

    const findByName = (assignmentId: string, name: string) =>
      db
        .select({ id: students.id, name: students.name, joinedAt: students.joinedAt })
        .from(students)
        .where(
          and(eq(students.assignmentId, assignmentId), eq(students.nameKey, name.toLowerCase())),
        )
        .pipe(Effect.orDie);

    return handlers.handleAll({
      info: Effect.fn(function* ({ params }) {
        const assignment = yield* findByCode(params.code);
        if (assignment.joinMode === "open") {
          return { title: assignment.title, joinMode: assignment.joinMode, names: [] };
        }
        const roster = yield* db
          .select({ name: students.name, joinedAt: students.joinedAt })
          .from(students)
          .where(eq(students.assignmentId, assignment.id))
          .orderBy(asc(students.name))
          .pipe(Effect.orDie);
        return {
          title: assignment.title,
          joinMode: assignment.joinMode,
          names: roster.map((row) => ({ name: row.name, joined: row.joinedAt !== null })),
        };
      }),

      join: Effect.fn(function* ({ params, payload }) {
        const assignment = yield* findByCode(params.code);
        let existing = (yield* findByName(assignment.id, payload.name))[0];

        if (existing === undefined) {
          if (assignment.joinMode === "list") return yield* new NotOnList();
          const total = yield* db
            .select({ value: count() })
            .from(students)
            .where(eq(students.assignmentId, assignment.id))
            .pipe(Effect.orDie);
          if ((total[0]?.value ?? 0) >= MAX_STUDENTS) return yield* new ClassFull();
          // Two devices can send the same new name at once. Only one row is kept.
          yield* db
            .insert(students)
            .values({
              assignmentId: assignment.id,
              name: payload.name,
              nameKey: payload.name.toLowerCase(),
              joinedAt: new Date(),
            })
            .onConflictDoNothing()
            .pipe(Effect.orDie);
          existing = (yield* findByName(assignment.id, payload.name))[0];
          if (existing === undefined) return yield* Effect.die("Student row missing after insert");
          return { studentId: StudentId.make(existing.id), name: existing.name };
        }

        if (existing.joinedAt !== null && !payload.resume) return yield* new NameInUse();
        if (existing.joinedAt === null) {
          yield* db
            .update(students)
            .set({ joinedAt: new Date() })
            .where(eq(students.id, existing.id))
            .pipe(Effect.orDie);
        }
        return { studentId: StudentId.make(existing.id), name: existing.name };
      }),
    });
  }),
);

export const StudentHandlers = HttpApiBuilder.group(
  Api,
  "student",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    return handlers.handleAll({
      assignment: Effect.fn(function* () {
        const student = yield* CurrentStudent;
        const owned = yield* db
          .select({ title: assignments.title })
          .from(assignments)
          .where(eq(assignments.id, student.assignmentId))
          .pipe(Effect.orDie);
        // Only the id and prompt are selected. The answer and rubric never leave the database here.
        const rows = yield* db
          .select({ id: problems.id, prompt: problems.prompt })
          .from(problems)
          .where(eq(problems.assignmentId, student.assignmentId))
          .orderBy(asc(problems.position))
          .pipe(Effect.orDie);
        return { title: owned[0]?.title ?? "", studentName: student.name, problems: rows };
      }),
    });
  }),
).pipe(Layer.provide(StudentAuthLayer));
