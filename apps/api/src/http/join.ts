import {
  Api,
  ClassFull,
  JoinCodeNotFound,
  MAX_STUDENTS,
  NameInUse,
  NotOnList,
  nameKey,
  StudentId,
} from "@autograder/shared";
import { and, asc, count, eq } from "drizzle-orm";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Changes } from "../data/changes.ts";
import { Db } from "../data/database.ts";
import { assignments, students } from "../data/schema.ts";

export const JoinHandlers = HttpApiBuilder.group(
  Api,
  "join",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    const changes = yield* Changes;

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
        .select({
          id: students.id,
          name: students.name,
          joinedAt: students.joinedAt,
          waiting: students.waiting,
        })
        .from(students)
        .where(and(eq(students.assignmentId, assignmentId), eq(students.nameKey, nameKey(name))))
        .pipe(Effect.orDie);

    const isFull = Effect.fn(function* (assignmentId: string) {
      const total = yield* db
        .select({ value: count() })
        .from(students)
        .where(eq(students.assignmentId, assignmentId))
        .pipe(Effect.orDie);
      return (total[0]?.value ?? 0) >= MAX_STUDENTS;
    });

    return handlers.handleAll({
      addMe: Effect.fn(function* ({ params, payload }) {
        const assignment = yield* findByCode(params.code);
        // With no class list there is nothing to be added to: the student just joins.
        if (assignment.joinMode === "open") return;
        if (yield* isFull(assignment.id)) return yield* new ClassFull();
        // Asking twice, or asking for a name already on the list, changes nothing.
        yield* db
          .insert(students)
          .values({
            assignmentId: assignment.id,
            name: payload.name,
            nameKey: nameKey(payload.name),
            waiting: true,
          })
          .onConflictDoNothing()
          .pipe(Effect.orDie);
        // The teacher's list shows the request at once.
        yield* changes.announceRoster(assignment.id);
      }),

      info: Effect.fn(function* ({ params }) {
        const assignment = yield* findByCode(params.code);
        if (assignment.joinMode === "open") {
          return { title: assignment.title, joinMode: assignment.joinMode, names: [] };
        }
        const roster = yield* db
          .select({ name: students.name, joinedAt: students.joinedAt })
          .from(students)
          .where(and(eq(students.assignmentId, assignment.id), eq(students.waiting, false)))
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
          if (yield* isFull(assignment.id)) return yield* new ClassFull();
          // Two devices can send the same new name at once. Only one row is kept.
          yield* db
            .insert(students)
            .values({
              assignmentId: assignment.id,
              name: payload.name,
              nameKey: nameKey(payload.name),
              joinedAt: new Date(),
            })
            .onConflictDoNothing()
            .pipe(Effect.orDie);
          existing = (yield* findByName(assignment.id, payload.name))[0];
          if (existing === undefined) return yield* Effect.die("Student row missing after insert");
          yield* changes.announceRoster(assignment.id);
          return { studentId: StudentId.make(existing.id), name: existing.name };
        }

        if (existing.waiting) return yield* new NotOnList();
        if (existing.joinedAt !== null && !payload.resume) return yield* new NameInUse();
        if (existing.joinedAt === null) {
          yield* db
            .update(students)
            .set({ joinedAt: new Date() })
            .where(eq(students.id, existing.id))
            .pipe(Effect.orDie);
          yield* changes.announceRoster(assignment.id);
        }
        return { studentId: StudentId.make(existing.id), name: existing.name };
      }),
    });
  }),
);
