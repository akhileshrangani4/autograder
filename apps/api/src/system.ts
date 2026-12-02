import { Api, DatabaseUnavailable } from "@autograder/shared";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";

export const SystemHandlers = HttpApiBuilder.group(
  Api,
  "system",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;
    return handlers.handleAll({
      health: () =>
        sql`SELECT 1`.pipe(
          Effect.as({ status: "ok" as const }),
          Effect.mapError(() => new DatabaseUnavailable()),
        ),
    });
  }),
);
