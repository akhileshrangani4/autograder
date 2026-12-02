import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Each migration runs once, in order of its number. Add new ones at the end and never edit an old one.
export const migrations = {
  "0001_teachers": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      CREATE TABLE teachers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `;
  }),
  "0002_teacher_link_token": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    // Only a hash of the token is stored, so reading the database does not reveal anyone's link.
    yield* sql`ALTER TABLE teachers ADD COLUMN link_token_hash text NOT NULL UNIQUE`;
  }),
  "0003_assignments": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      CREATE TABLE assignments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        teacher_id uuid NOT NULL REFERENCES teachers (id) ON DELETE CASCADE,
        title text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `;
    yield* sql`CREATE INDEX assignments_teacher_id ON assignments (teacher_id, created_at DESC)`;
    // A rubric is a list of { id, description, points }. It is only ever read and written whole
    // with its problem, so it is one JSON column and not a table.
    yield* sql`
      CREATE TABLE problems (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        assignment_id uuid NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
        position int NOT NULL,
        prompt text NOT NULL,
        answer text NOT NULL,
        rubric jsonb NOT NULL,
        UNIQUE (assignment_id, position)
      )
    `;
  }),
};
