import {
  AlreadyPublished,
  Api,
  type AssignmentDraft,
  AssignmentId,
  AssignmentLocked,
  AssignmentNotFound,
  ClassListNotFound,
  CurrentTeacher,
  mostMissed,
  type RosterStatus,
  StudentId,
  StudentNotFound,
  type TeacherId,
  TooManyRequests,
  WritingFailed,
} from "@autograder/shared";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { Effect, Layer, Option, Stream } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "../data/database.ts";
import { LiveUpdates } from "../data/live.ts";
import { assignments, classLists, problems, students, submissions } from "../data/schema.ts";
import { allow, type Uses } from "./hourly-limit.ts";
import { newJoinCode } from "./join-code.ts";
import { TeacherAuthLayer } from "./teachers.ts";
import { Writer } from "./writer.ts";

/** How many times one address may ask the AI to write in an hour. */
export const WRITES_PER_HOUR = 20;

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

function rosterStatus(row: { joinedAt: Date | null; waiting: boolean }): RosterStatus {
  if (row.waiting) return "waiting";
  if (row.joinedAt === null) return "listed";
  return "joined";
}

export const AssignmentsHandlers = HttpApiBuilder.group(
  Api,
  "assignments",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    const live = yield* LiveUpdates;
    const writer = yield* Writer;
    // Kept in memory: it resets when the API restarts, which only ever loosens the limit.
    const writes: Uses = new Map();

    const load = Effect.fn(function* (teacherId: TeacherId, id: AssignmentId) {
      const owned = yield* db
        .select({
          title: assignments.title,
          joinCode: assignments.joinCode,
          joinMode: assignments.joinMode,
        })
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
      return { id, ...assignment, problems: rows };
    });

    const loadRoster = Effect.fn(function* (assignmentId: AssignmentId) {
      const rows = yield* db
        .select({
          id: students.id,
          name: students.name,
          joinedAt: students.joinedAt,
          waiting: students.waiting,
        })
        .from(students)
        .where(eq(students.assignmentId, assignmentId))
        .orderBy(asc(students.name))
        .pipe(Effect.orDie);
      return rows.map((row) => ({
        id: StudentId.make(row.id),
        name: row.name,
        status: rosterStatus(row),
      }));
    });

    // A code nobody else has. Two teachers publishing in the same instant could still pick the
    // same one; the unique column then fails the second publish, and the teacher tries again.
    const freeJoinCode = Effect.fn(function* () {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = newJoinCode();
        const taken = yield* db
          .select({ id: assignments.id })
          .from(assignments)
          .where(eq(assignments.joinCode, code))
          .pipe(Effect.orDie);
        if (taken.length === 0) return code;
      }
      return yield* Effect.die("No free join code after 5 tries");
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

      write: Effect.fn(function* ({ payload, request }) {
        // Teacher links are free to make, so the limit is per address, not per teacher.
        const forwarded = request.headers["x-forwarded-for"]?.split(",")[0]?.trim();
        const address = forwarded ?? Option.getOrElse(request.remoteAddress, () => "unknown");
        if (!allow(writes, address, WRITES_PER_HOUR, Date.now())) {
          return yield* new TooManyRequests();
        }
        return yield* writer.write(payload).pipe(
          Effect.tapError((error) => Effect.logWarning("Could not write a draft", error.reason)),
          Effect.mapError(() => new WritingFailed()),
        );
      }),

      list: Effect.fn(function* () {
        const teacher = yield* CurrentTeacher;
        const rows = yield* db
          .select({
            id: assignments.id,
            title: assignments.title,
            problemCount: count(problems.id),
            joinCode: assignments.joinCode,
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
        yield* load(teacher.id, params.id);
        // Replacing deletes the old problems, which would take any submitted work with them.
        const submitted = yield* db
          .select({ id: submissions.id })
          .from(submissions)
          .innerJoin(problems, eq(problems.id, submissions.problemId))
          .where(eq(problems.assignmentId, params.id))
          .limit(1)
          .pipe(Effect.orDie);
        if (submitted.length > 0) return yield* new AssignmentLocked();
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

      publish: Effect.fn(function* ({ params, payload }) {
        const teacher = yield* CurrentTeacher;
        const current = yield* load(teacher.id, params.id);
        if (current.joinCode !== null) return yield* new AlreadyPublished();

        let roster: readonly string[] = [];
        if (payload.joinMode === "list") {
          const lists = yield* db
            .select({ names: classLists.names })
            .from(classLists)
            .where(
              and(eq(classLists.id, payload.classListId), eq(classLists.teacherId, teacher.id)),
            )
            .pipe(Effect.orDie);
          const list = lists[0];
          if (list === undefined) return yield* new ClassListNotFound();
          roster = list.names;
        }

        const joinCode = yield* freeJoinCode();
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              yield* tx
                .update(assignments)
                .set({ joinCode, joinMode: payload.joinMode, publishedAt: new Date() })
                .where(eq(assignments.id, params.id));
              // The names are copied, so editing the class list later does not change this class.
              const rows = roster.map((name) => ({
                assignmentId: params.id,
                name,
                nameKey: name.toLowerCase(),
              }));
              if (rows.length > 0) yield* tx.insert(students).values(rows);
            }),
          )
          .pipe(Effect.orDie);
        return yield* load(teacher.id, params.id);
      }),

      grades: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        yield* load(teacher.id, params.id);
        return live.forAssignment(params.id).pipe(
          Stream.map((change) => ({
            submissionId: change.submissionId,
            studentId: StudentId.make(change.studentId),
            problemId: change.problemId,
            state: change.state,
            score: change.score,
            needsReview: change.needsReview,
          })),
        );
      }),

      insights: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        const assignment = yield* load(teacher.id, params.id);
        // A score the teacher set by hand no longer matches what the model saw, so it is left out.
        const work = yield* db
          .select({ problemId: submissions.problemId, criteria: submissions.criteria })
          .from(submissions)
          .innerJoin(problems, eq(problems.id, submissions.problemId))
          .where(
            and(
              eq(problems.assignmentId, params.id),
              eq(submissions.state, "graded"),
              eq(submissions.overridden, false),
            ),
          )
          .pipe(Effect.orDie);
        return mostMissed(assignment.problems, work);
      }),

      roster: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        yield* load(teacher.id, params.id);
        return yield* loadRoster(params.id);
      }),

      addStudent: Effect.fn(function* ({ params }) {
        const teacher = yield* CurrentTeacher;
        yield* load(teacher.id, params.id);
        const added = yield* db
          .update(students)
          .set({ waiting: false })
          .where(and(eq(students.id, params.studentId), eq(students.assignmentId, params.id)))
          .returning({ id: students.id })
          .pipe(Effect.orDie);
        if (added.length === 0) return yield* new StudentNotFound();
        return yield* loadRoster(params.id);
      }),
    });
  }),
).pipe(Layer.provide(TeacherAuthLayer));
