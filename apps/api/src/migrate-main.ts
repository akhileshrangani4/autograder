import { BunRuntime } from "@effect/platform-bun";
import { Effect } from "effect";
import { Db } from "./data/database.ts";

// Runs every migration and exits. The deployed app runs this once before a deploy starts its
// servers, so two servers that start together find nothing left to change and cannot collide.
Effect.log("Migrations are up to date").pipe(Effect.provide(Db.layerMigrated), BunRuntime.runMain);
