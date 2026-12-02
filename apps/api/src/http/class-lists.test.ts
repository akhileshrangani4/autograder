import { expect, test } from "bun:test";
import { Schema } from "effect";
import { newTeacher, startApi } from "../testing.ts";

// These tests need the local Postgres: `bun run db:up`.

const api = startApi();

function save(token: string, body: unknown): Promise<Response> {
  return api.call("POST", "/class-lists", token, body);
}

function list(token: string): Promise<Response> {
  return api.call("GET", "/class-lists", token);
}

test("a saved class list comes back with its names in the order given", async () => {
  const token = await newTeacher(api);
  const saved = await save(token, { name: " Period 3 ", names: ["Maya", " Leo ", "Aiko"] });
  expect(saved.status).toBe(200);

  const lists = Schema.decodeUnknownSync(Schema.Array(Schema.Unknown))(
    await (await list(token)).json(),
  );
  expect(lists).toEqual([await saved.json()]);
  expect(lists[0]).toMatchObject({ name: "Period 3", names: ["Maya", "Leo", "Aiko"] });
});

test("a teacher sees only their own class lists", async () => {
  const [mine, theirs] = [await newTeacher(api), await newTeacher(api)];
  await save(theirs, { name: "Period 1", names: ["Sam"] });
  expect(await (await list(mine)).json()).toEqual([]);
});

test("a list with no names, or the same name twice, is refused", async () => {
  const token = await newTeacher(api);
  expect((await save(token, { name: "Empty", names: [] })).status).toBe(400);
  expect((await save(token, { name: "Twins", names: ["Maya", "maya"] })).status).toBe(400);
});
