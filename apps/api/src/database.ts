import { BunServices } from "@effect/platform-bun";
import { PgClient, PgMigrator } from "@effect/sql-pg";
import { Config, Layer, Redacted } from "effect";
import { migrations } from "./migrations.ts";

const LOCAL_URL = "postgres://autograder:autograder@localhost:5433/autograder";

const ClientLayer = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL").pipe(Config.withDefault(Redacted.make(LOCAL_URL))),
});

const MigratorLayer = PgMigrator.layer({ loader: PgMigrator.fromRecord(migrations) });

/** A Postgres client whose database has every migration applied. */
export const DatabaseLayer = MigratorLayer.pipe(
  Layer.provideMerge(ClientLayer),
  Layer.provide(BunServices.layer),
);
