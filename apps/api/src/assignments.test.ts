import { afterAll, expect, test } from "bun:test";
import { Assignment, type AssignmentDraft } from "@autograder/shared";
import { Layer, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Db } from "./database.ts";
import { Routes } from "./routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(Db.layer), Layer.provide(HttpServer.layerServices)),
);

afterAll(dispose);

const draft: AssignmentDraft = {
  title: "Linear equations",
  problems: [
    {
      prompt: "Solve for x: 3x + 5 = 20",
      answer: "x = 5",
      rubric: [
        { description: "Subtracts 5 from both sides", points: 1 },
        { description: "States x = 5", points: 2 },
      ],
    },
    {
      prompt: "Solve for y: 2y = 8",
      answer: "y = 4",
      rubric: [{ description: "States y = 4", points: 1 }],
    },
  ],
};

async function newTeacher(): Promise<string> {
  const response = await handler(new Request("http://localhost/teachers", { method: "POST" }));
  const body = Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(
    await response.json(),
  );
  return body.token;
}

function call(token: string, method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  return handler(new Request(`http://localhost${path}`, init));
}

async function create(token: string, body: unknown = draft): Promise<Assignment> {
  const response = await call(token, "POST", "/assignments", body);
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(Assignment)(await response.json());
}

test("a saved assignment reads back with its problems and rubrics in order", async () => {
  const token = await newTeacher();
  const created = await create(token);
  const read = await call(token, "GET", `/assignments/${created.id}`);

  expect(await read.json()).toEqual(created);
  expect(created.title).toBe("Linear equations");
  expect(created.problems.map((problem) => problem.prompt)).toEqual([
    "Solve for x: 3x + 5 = 20",
    "Solve for y: 2y = 8",
  ]);
  expect(created.problems[0]?.rubric.map((criterion) => criterion.points)).toEqual([1, 2]);
});

test("the teacher's list shows their assignments and nobody else's", async () => {
  const [mine, theirs] = [await newTeacher(), await newTeacher()];
  const created = await create(mine);
  await create(theirs);

  const list = await call(mine, "GET", "/assignments");
  expect(await list.json()).toEqual([
    { id: created.id, title: created.title, problemCount: 2, joinCode: null },
  ]);
});

test("replacing an assignment changes its title and problems", async () => {
  const token = await newTeacher();
  const created = await create(token);
  const firstProblem = draft.problems.slice(0, 1);

  const replaced = await call(token, "PUT", `/assignments/${created.id}`, {
    title: "Just one",
    problems: firstProblem,
  });
  expect(replaced.status).toBe(200);

  const read = Schema.decodeUnknownSync(Assignment)(
    await (await call(token, "GET", `/assignments/${created.id}`)).json(),
  );
  expect(read.title).toBe("Just one");
  expect(read.problems).toHaveLength(1);
});

test("another teacher cannot read or change an assignment", async () => {
  const [owner, other] = [await newTeacher(), await newTeacher()];
  const created = await create(owner);

  expect((await call(other, "GET", `/assignments/${created.id}`)).status).toBe(404);
  expect((await call(other, "PUT", `/assignments/${created.id}`, draft)).status).toBe(404);
  const stillThere = await call(owner, "GET", `/assignments/${created.id}`);
  expect(await stillThere.json()).toEqual(created);
});

test("an assignment with no problems, or a problem with no rubric, is refused", async () => {
  const token = await newTeacher();
  const noProblems = await call(token, "POST", "/assignments", { title: "Empty", problems: [] });
  const noRubric = await call(token, "POST", "/assignments", {
    title: "No rubric",
    problems: [{ prompt: "1 + 1", answer: "2", rubric: [] }],
  });
  expect(noProblems.status).toBe(400);
  expect(noRubric.status).toBe(400);
});

test("assignments need a teacher token", async () => {
  const response = await handler(new Request("http://localhost/assignments"));
  expect(response.status).toBe(401);
});

async function saveClassList(token: string, names: readonly string[]): Promise<string> {
  const response = await call(token, "POST", "/class-lists", { name: "Period 3", names });
  const body = Schema.decodeUnknownSync(Schema.Struct({ id: Schema.String }))(
    await response.json(),
  );
  return body.id;
}

async function publish(token: string, id: string, body: unknown): Promise<Response> {
  return call(token, "POST", `/assignments/${id}/publish`, body);
}

test("a new assignment has no join code until it is published", async () => {
  const token = await newTeacher();
  const created = await create(token);
  expect(created.joinCode).toBeNull();

  const response = await publish(token, created.id, { joinMode: "open" });
  const published = Schema.decodeUnknownSync(Assignment)(await response.json());
  expect(published.joinCode).toMatch(/^\d{6}$/);
  expect(published.joinMode).toBe("open");

  const read = await call(token, "GET", `/assignments/${created.id}`);
  expect(await read.json()).toEqual(published);
});

test("publishing with a class list keeps the join code and the list mode", async () => {
  const token = await newTeacher();
  const created = await create(token);
  const classListId = await saveClassList(token, ["Maya", "Leo"]);

  const response = await publish(token, created.id, { joinMode: "list", classListId });
  const published = Schema.decodeUnknownSync(Assignment)(await response.json());
  expect(published.joinMode).toBe("list");
  expect(published.joinCode).toMatch(/^\d{6}$/);
});

test("an assignment can only be published once", async () => {
  const token = await newTeacher();
  const created = await create(token);
  expect((await publish(token, created.id, { joinMode: "open" })).status).toBe(200);
  expect((await publish(token, created.id, { joinMode: "open" })).status).toBe(409);
});

test("publishing with someone else's class list, or someone else's assignment, is refused", async () => {
  const [owner, other] = [await newTeacher(), await newTeacher()];
  const created = await create(owner);
  const othersList = await saveClassList(other, ["Sam"]);

  const withTheirList = await publish(owner, created.id, {
    joinMode: "list",
    classListId: othersList,
  });
  expect(withTheirList.status).toBe(404);
  expect((await publish(other, created.id, { joinMode: "open" })).status).toBe(404);

  const read = Schema.decodeUnknownSync(Assignment)(
    await (await call(owner, "GET", `/assignments/${created.id}`)).json(),
  );
  expect(read.joinCode).toBeNull();
});
