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
};
