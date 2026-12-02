import type { JoinMode, Mark, RubricCriterion, SubmissionState } from "@autograder/shared";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Every table. After changing this file, run `bun run db:generate` to write the migration.

export const teachers = pgTable("teachers", {
  id: uuid().primaryKey().defaultRandom(),
  // Only a hash of the link token is stored, so reading the database does not reveal anyone's link.
  linkTokenHash: text("link_token_hash").notNull().unique(),
  // True for a teacher made with the load-test key. Their classes are graded by the simulated
  // model, never the real one.
  loadTest: boolean("load_test").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assignments = pgTable(
  "assignments",
  {
    id: uuid().primaryKey().defaultRandom(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    title: text().notNull(),
    // All three are null until the teacher publishes.
    joinCode: text("join_code").unique(),
    joinMode: text("join_mode").$type<JoinMode>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("assignments_teacher_id").on(table.teacherId, table.createdAt.desc())],
);

export const problems = pgTable(
  "problems",
  {
    id: uuid().primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    prompt: text().notNull(),
    answer: text().notNull(),
    // A rubric is only ever read and written whole with its problem, so it is one JSON column.
    rubric: jsonb().$type<readonly RubricCriterion[]>().notNull(),
  },
  (table) => [unique().on(table.assignmentId, table.position)],
);

export const classLists = pgTable(
  "class_lists",
  {
    id: uuid().primaryKey().defaultRandom(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    name: text().notNull(),
    // Student names, in the order the teacher pasted them.
    names: jsonb().$type<readonly string[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("class_lists_teacher_id").on(table.teacherId, table.createdAt.desc())],
);

export const students = pgTable(
  "students",
  {
    id: uuid().primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    name: text().notNull(),
    // The name in lower case. It keeps "Maya" and "maya" from being two students.
    nameKey: text("name_key").notNull(),
    // Null while the student is on the class list but has not joined yet.
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    // True while a student has asked to be added and the teacher has not added them yet.
    waiting: boolean().notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.assignmentId, table.nameKey)],
);

export const submissions = pgTable(
  "submissions",
  {
    id: uuid().primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    // Where the whiteboard image is stored. Null for a blank submission.
    imageKey: text("image_key"),
    state: text().$type<SubmissionState>().notNull(),
    // Null until graded.
    score: integer(),
    // Which rubric criteria the model said were met. Null until graded. Never sent to students.
    criteria: jsonb().$type<readonly { readonly id: string; readonly met: boolean }[]>(),
    // True when an answer was too close to call and the teacher should look.
    needsReview: boolean("needs_review").notNull().default(false),
    // One sentence on what the student wrote, for the teacher. Written the first time they look.
    note: text(),
    // True once the teacher has set the score by hand.
    overridden: boolean().notNull().default(false),
    // When a worker took this submission. A worker that dies leaves it set and the state `grading`.
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    // True once the submission has been put back in line after a worker died holding it.
    requeued: boolean().notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // One attempt per student per problem. This is what makes a repeated submit do nothing.
    unique().on(table.studentId, table.problemId),
    // The worker takes the oldest waiting work, so it must find it without reading every row.
    index("submissions_state_created_at").on(table.state, table.createdAt),
    // The teacher's report reads every submission for the problems of one assignment.
    index("submissions_problem_id").on(table.problemId),
  ],
);

export const drafts = pgTable(
  "drafts",
  {
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    problemId: uuid("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    // The whiteboard as the student left it. Read and written whole.
    marks: jsonb().$type<readonly Mark[]>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // One whiteboard per student per problem. Each save replaces it.
    primaryKey({ columns: [table.studentId, table.problemId] }),
    // Replacing a problem deletes its whiteboards, which are found by problem.
    index("drafts_problem_id").on(table.problemId),
  ],
);
