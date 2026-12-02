import { afterAll, expect, test } from "bun:test";
import { Assignment, JoinedStudent } from "@autograder/shared";
import { Layer, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Db } from "./database.ts";
import { Routes } from "./routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(Db.layer), Layer.provide(HttpServer.layerServices)),
);

afterAll(dispose);

function call(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  return handler(new Request(`http://localhost${path}`, init));
}

/** Publishes a one-problem assignment and returns its join code. */
async function publishedCode(names?: readonly string[]): Promise<string> {
  const created = await call("POST", "/teachers");
  const { token } = Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(
    await created.json(),
  );
  const saved = await call("POST", "/assignments", token, {
    title: "Linear equations",
    problems: [
      {
        prompt: "Solve for x: 3x + 5 = 20",
        answer: "x = 5",
        rubric: [{ description: "States x = 5", points: 1 }],
      },
    ],
  });
  const { id } = Schema.decodeUnknownSync(Assignment)(await saved.json());

  let publish: unknown = { joinMode: "open" };
  if (names !== undefined) {
    const list = await call("POST", "/class-lists", token, { name: "Period 3", names });
    const { id: classListId } = Schema.decodeUnknownSync(Schema.Struct({ id: Schema.String }))(
      await list.json(),
    );
    publish = { joinMode: "list", classListId };
  }
  const published = await call("POST", `/assignments/${id}/publish`, token, publish);
  const { joinCode } = Schema.decodeUnknownSync(Assignment)(await published.json());
  if (joinCode === null) throw new Error("publish returned no join code");
  return joinCode;
}

async function join(code: string, name: string, resume = false): Promise<Response> {
  return call("POST", `/join/${code}`, undefined, { name, resume });
}

async function joined(response: Response): Promise<JoinedStudent> {
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(JoinedStudent)(await response.json());
}

test("with a class list, the join screen shows the names in alphabetical order and who has joined", async () => {
  const code = await publishedCode(["Maya", "Leo"]);
  await joined(await join(code, "Maya"));

  const info = await call("GET", `/join/${code}`);
  expect(await info.json()).toEqual({
    title: "Linear equations",
    joinMode: "list",
    names: [
      { name: "Leo", joined: false },
      { name: "Maya", joined: true },
    ],
  });
});

test("with a class list, a name that is not on it cannot join", async () => {
  const code = await publishedCode(["Maya"]);
  expect((await join(code, "Zed")).status).toBe(403);
});

test("in open mode, a student joins by typing a name and no names are listed", async () => {
  const code = await publishedCode();
  const student = await joined(await join(code, "  Aiko "));
  expect(student.name).toBe("Aiko");

  const info = await call("GET", `/join/${code}`);
  expect(await info.json()).toEqual({ title: "Linear equations", joinMode: "open", names: [] });
});

test("a name already in use must be confirmed, and then resumes as the same student", async () => {
  const code = await publishedCode();
  const first = await joined(await join(code, "Maya"));

  expect((await join(code, "maya")).status).toBe(409);
  const resumed = await joined(await join(code, "maya", true));
  expect(resumed).toEqual(first);
});

test("a joined student sees the prompts but never the answer or the rubric", async () => {
  const code = await publishedCode();
  const student = await joined(await join(code, "Maya"));

  const response = await call("GET", "/student/assignment", student.studentId);
  const text = await response.text();
  expect(JSON.parse(text)).toMatchObject({
    title: "Linear equations",
    studentName: "Maya",
    problems: [{ prompt: "Solve for x: 3x + 5 = 20" }],
  });
  expect(text).not.toContain("x = 5");
  expect(text).not.toContain("rubric");
});

test("an unknown code, or a made-up student id, is refused", async () => {
  expect((await call("GET", "/join/000000")).status).toBe(404);
  expect((await join("000000", "Maya")).status).toBe(404);
  expect((await call("GET", "/student/assignment")).status).toBe(401);
  expect((await call("GET", "/student/assignment", crypto.randomUUID())).status).toBe(401);
  expect((await call("GET", "/student/assignment", "not-an-id")).status).toBe(401);
});
