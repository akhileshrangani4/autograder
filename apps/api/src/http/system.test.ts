import { afterAll, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Db } from "../data/database.ts";
import { teachers } from "../data/schema.ts";
import { AppLayer, Routes } from "../routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(AppLayer), Layer.provide(HttpServer.layerServices)),
);

afterAll(dispose);

test("the health check answers ok when the database is reachable", async () => {
  const response = await handler(new Request("http://localhost/health"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("starting the server creates the tables", async () => {
  const rows = await Effect.gen(function* () {
    const db = yield* Db;
    return yield* db.select({ id: teachers.id }).from(teachers).limit(1);
  }).pipe(Effect.provide(Db.layer), Effect.runPromise);
  expect(Array.isArray(rows)).toBe(true);
});
