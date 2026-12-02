import type { RubricCriterion } from "@autograder/shared";
import { index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

// Every table. After changing this file, run `bun run db:generate` to write the migration.

export const teachers = pgTable("teachers", {
  id: uuid().primaryKey().defaultRandom(),
  // Only a hash of the link token is stored, so reading the database does not reveal anyone's link.
  linkTokenHash: text("link_token_hash").notNull().unique(),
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
