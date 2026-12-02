import { Api, DatabaseUnavailable } from "@autograder/shared";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "../data/database.ts";
import { teachers } from "../data/schema.ts";

export const SystemHandlers = HttpApiBuilder.group(
  Api,
  "system",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    return handlers.handleAll({
      // Any real query proves the database answers. This one reads at most one row.
      health: () =>
        db
          .select({ id: teachers.id })
          .from(teachers)
          .limit(1)
          .pipe(
            Effect.as({ status: "ok" as const }),
            Effect.mapError(() => new DatabaseUnavailable()),
          ),
    });
  }),
);
