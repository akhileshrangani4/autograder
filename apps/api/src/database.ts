import { join } from "node:path";
import { BunServices } from "@effect/platform-bun";
import { PgClient } from "@effect/sql-pg";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Config, Context, Effect, Layer, Redacted } from "effect";

const LOCAL_URL = "postgres://autograder:autograder@localhost:5433/autograder";
const MIGRATIONS_FOLDER = join(import.meta.dir, "..", "migrations");

const ClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL").pipe(Config.withDefault(Redacted.make(LOCAL_URL))),
}).pipe(Layer.provide(BunServices.layer));

const WAKE_CHANNEL = "submission_queued";

/** How the API tells the grading worker that a submission is waiting. */
export class Wake extends Context.Service<
  Wake,
  {
    /** Never fails: a missed wake only means the worker finds the submission on its next look. */
    readonly notify: Effect.Effect<void>;
    readonly listen: ReturnType<PgClient.PgClient["listen"]>;
  }
>()("autograder/Wake") {
  static readonly layer = Layer.effect(
    Wake,
    Effect.gen(function* () {
      const pg = yield* PgClient.PgClient;
      return Wake.of({
        notify: pg.notify(WAKE_CHANNEL, "").pipe(Effect.ignore),
        listen: pg.listen(WAKE_CHANNEL),
      });
    }),
  ).pipe(Layer.provide(ClientLayer));
}

/** The database, queried through Drizzle. Every migration has run before anything can use it. */
export class Db extends Context.Service<
  Db,
  Effect.Success<ReturnType<typeof PgDrizzle.makeWithDefaults>>
>()("autograder/Db") {
  static readonly layer = Layer.effect(
    Db,
    Effect.gen(function* () {
      const db = yield* PgDrizzle.makeWithDefaults();
      yield* migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      return db;
    }),
  ).pipe(Layer.provide(ClientLayer));
}
