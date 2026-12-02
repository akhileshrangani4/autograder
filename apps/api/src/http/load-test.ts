import { createHash, timingSafeEqual } from "node:crypto";
import { Api, Unauthorized } from "@autograder/shared";
import { count, inArray } from "drizzle-orm";
import { Config, Effect, Option, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Db } from "../data/database.ts";
import { submissions } from "../data/schema.ts";

/** The header a load test sends to prove it holds the load-test key. */
export const LOAD_TEST_HEADER = "x-load-test-key";

const digest = (text: string) => createHash("sha256").update(text).digest();

/**
 * Checks a load-test key. Without `LOAD_TEST_KEY` set, no key is ever right, so a deployment
 * that has not asked for load testing has none.
 */
export const checkLoadTestKey = Effect.gen(function* () {
  const key = yield* Config.option(Config.Redacted("LOAD_TEST_KEY")).pipe(Effect.orDie);
  return (given: string | undefined): boolean => {
    if (given === undefined || Option.isNone(key)) return false;
    return timingSafeEqual(digest(given), digest(Redacted.value(key.value)));
  };
});

export const LoadTestHandlers = HttpApiBuilder.group(
  Api,
  "loadTest",
  Effect.fn(function* (handlers) {
    const db = yield* Db;
    const isKey = yield* checkLoadTestKey;
    return handlers.handleAll({
      stats: Effect.fn(function* ({ request }) {
        if (!isKey(request.headers[LOAD_TEST_HEADER])) return yield* new Unauthorized();
        const rows = yield* db
          .select({ state: submissions.state, total: count() })
          .from(submissions)
          .where(inArray(submissions.state, ["queued", "grading"]))
          .groupBy(submissions.state)
          .pipe(Effect.orDie);
        const of = (state: string) => rows.find((row) => row.state === state)?.total ?? 0;
        return { queued: of("queued"), grading: of("grading") };
      }),
    });
  }),
);
