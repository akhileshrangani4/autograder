import { afterAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { Effect, Layer, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Db } from "../data/database.ts";
import { teachers } from "../data/schema.ts";
import { AppLayer, Routes } from "../routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(AppLayer), Layer.provide(HttpServer.layerServices)),
);

afterAll(dispose);

const Created = Schema.Struct({ token: Schema.String });

async function createTeacher(): Promise<string> {
  const response = await handler(new Request("http://localhost/teachers", { method: "POST" }));
  expect(response.status).toBe(200);
  const body = Schema.decodeUnknownSync(Created)(await response.json());
  return body.token;
}

function getTeacher(token?: string): Promise<Response> {
  const headers = new Headers();
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
  return handler(new Request("http://localhost/teacher", { headers }));
}

test("a new teacher gets a token that opens their account", async () => {
  const token = await createTeacher();
  const first = await getTeacher(token);
  const second = await getTeacher(token);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual(await second.json());
});

test("two teachers get different tokens and different accounts", async () => {
  const [a, b] = [await createTeacher(), await createTeacher()];
  expect(a).not.toBe(b);
  const [accountA, accountB] = [await getTeacher(a), await getTeacher(b)];
  expect(await accountA.json()).not.toEqual(await accountB.json());
});

test("a missing or made-up token is refused", async () => {
  expect((await getTeacher()).status).toBe(401);
  expect((await getTeacher("not-a-real-token")).status).toBe(401);
});

test("the token itself is never stored", async () => {
  const token = await createTeacher();
  const rows = await Effect.gen(function* () {
    const db = yield* Db;
    return yield* db
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.linkTokenHash, token));
  }).pipe(Effect.provide(Db.layer), Effect.runPromise);
  expect(rows).toEqual([]);
});
