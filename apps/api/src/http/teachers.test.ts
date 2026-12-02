import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Db } from "../data/database.ts";
import { teachers } from "../data/schema.ts";
import { newTeacher, startApi } from "../testing.ts";
import { LOAD_TEST_HEADER } from "./load-test.ts";

// These tests need the local Postgres: `bun run db:up`.

const api = startApi();

function getTeacher(token?: string): Promise<Response> {
  return api.call("GET", "/teacher", token);
}

test("a new teacher gets a token that opens their account", async () => {
  const token = await newTeacher(api);
  const first = await getTeacher(token);
  const second = await getTeacher(token);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual(await second.json());
});

test("two teachers get different tokens and different accounts", async () => {
  const [a, b] = [await newTeacher(api), await newTeacher(api)];
  expect(a).not.toBe(b);
  const [accountA, accountB] = [await getTeacher(a), await getTeacher(b)];
  expect(await accountA.json()).not.toEqual(await accountB.json());
});

test("a missing or made-up token is refused", async () => {
  expect((await getTeacher()).status).toBe(401);
  expect((await getTeacher("not-a-real-token")).status).toBe(401);
});

test("the token itself is never stored", async () => {
  const token = await newTeacher(api);
  const rows = await Effect.gen(function* () {
    const db = yield* Db;
    return yield* db
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.linkTokenHash, token));
  }).pipe(Effect.provide(Db.layer), Effect.runPromise);
  expect(rows).toEqual([]);
});

test("a server with no load-test key set accepts no key", async () => {
  const headers = { [LOAD_TEST_HEADER]: "a-guess" };
  const teacher = await api.handler(
    new Request("http://localhost/teachers", { method: "POST", headers }),
  );
  const stats = await api.handler(new Request("http://localhost/load-test/stats", { headers }));
  expect(teacher.status).toBe(401);
  expect(stats.status).toBe(401);
});
