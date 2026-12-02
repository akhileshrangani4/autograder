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
};
