import { afterAll, expect, test } from "bun:test";
import { Layer, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Db } from "./database.ts";
import { Routes } from "./routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(Db.layer), Layer.provide(HttpServer.layerServices)),
);

afterAll(dispose);

async function newTeacher(): Promise<string> {
  const response = await handler(new Request("http://localhost/teachers", { method: "POST" }));
  const body = Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(
    await response.json(),
  );
  return body.token;
}

function save(token: string, body: unknown): Promise<Response> {
  return handler(
    new Request("http://localhost/class-lists", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function list(token: string): Promise<Response> {
  return handler(
    new Request("http://localhost/class-lists", { headers: { Authorization: `Bearer ${token}` } }),
  );
}

test("a saved class list comes back with its names in the order given", async () => {
  const token = await newTeacher();
  const saved = await save(token, { name: " Period 3 ", names: ["Maya", " Leo ", "Aiko"] });
  expect(saved.status).toBe(200);

  const lists = Schema.decodeUnknownSync(Schema.Array(Schema.Unknown))(
    await (await list(token)).json(),
  );
  expect(lists).toEqual([await saved.json()]);
  expect(lists[0]).toMatchObject({ name: "Period 3", names: ["Maya", "Leo", "Aiko"] });
});

test("a teacher sees only their own class lists", async () => {
  const [mine, theirs] = [await newTeacher(), await newTeacher()];
  await save(theirs, { name: "Period 1", names: ["Sam"] });
  expect(await (await list(mine)).json()).toEqual([]);
});

test("a list with no names, or the same name twice, is refused", async () => {
  const token = await newTeacher();
  expect((await save(token, { name: "Empty", names: [] })).status).toBe(400);
  expect((await save(token, { name: "Twins", names: ["Maya", "maya"] })).status).toBe(400);
});
