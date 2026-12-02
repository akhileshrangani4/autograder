import { afterAll, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { SqlClient } from "effect/sql";
import { DatabaseLayer } from "./database.ts";
import { Routes } from "./routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(DatabaseLayer), Layer.provide(HttpServer.layerServices)),
);

afterAll(dispose);

test("the health check answers ok when the database is reachable", async () => {
  const response = await handler(new Request("http://localhost/health"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("starting the server creates the tables", async () => {
  const tables = await Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return yield* sql<{ name: string }>`
      SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public'
    `;
  }).pipe(Effect.provide(DatabaseLayer), Effect.runPromise);
  expect(tables.map((table) => table.name)).toContain("teachers");
});
