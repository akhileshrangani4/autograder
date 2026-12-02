import { join } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { PgClient } from "@effect/sql-pg";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Config, Context, Effect, Layer, Redacted } from "effect";

const LOCAL_URL = "postgres://autograder:autograder@localhost:5433/autograder";
const MIGRATIONS_FOLDER = join(import.meta.dir, "..", "..", "migrations");

export const ClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL").pipe(Config.withDefault(Redacted.make(LOCAL_URL))),
}).pipe(Layer.provide(BunServices.layer));

/** The database, queried through Drizzle. */
export class Db extends Context.Service<
  Db,
  Effect.Success<ReturnType<typeof PgDrizzle.makeWithDefaults>>
>()("autograder/Db") {
  /** Expects the tables to be there already. */
  static readonly layer = Layer.effect(Db, PgDrizzle.makeWithDefaults()).pipe(
    Layer.provide(ClientLayer),
  );

  /**
   * Runs every migration before anything can use the database. The HTTP server and
   * `migrate-main.ts` use this. Two programs that migrate at the same moment both try to make
   * the same change, and one fails, so the deployed app runs `migrate-main.ts` alone first.
   */
  static readonly layerMigrated = Layer.effect(
    Db,
    Effect.gen(function* () {
      const db = yield* PgDrizzle.makeWithDefaults();
      yield* migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      return db;
    }),
  ).pipe(Layer.provide(ClientLayer));
}
