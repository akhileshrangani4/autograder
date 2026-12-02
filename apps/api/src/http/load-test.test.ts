import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Fiber, Layer } from "effect";
import { Grader } from "../grading/grader.ts";
import { runWorker } from "../grading/worker.ts";
import { AppLayer } from "../routes.ts";
import {
  newStudent,
  newTeacher,
  PNG,
  publishAssignment,
  startApi,
  startWorkerRuntime,
} from "../testing.ts";
import { LOAD_TEST_HEADER } from "./load-test.ts";

// These tests need the local Postgres: `bun run db:up`.

const KEY = "the-load-test-key";
const api = startApi(
  Layer.provideMerge(
    AppLayer,
    ConfigProvider.layer(ConfigProvider.fromUnknown({ LOAD_TEST_KEY: KEY })),
  ),
);
const runtime = startWorkerRuntime();

function send(to: typeof api, method: "GET" | "POST", path: string, key?: string) {
  const headers = new Headers();
  if (key !== undefined) headers.set(LOAD_TEST_HEADER, key);
  return to.handler(new Request(`http://localhost${path}`, { method, headers }));
}

test("the load-test key reads how much grading work is waiting", async () => {
  const response = await send(api, "GET", "/load-test/stats", KEY);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    queued: expect.any(Number),
    grading: expect.any(Number),
  });
});

test("the waiting work is hidden from a caller with no key or the wrong key", async () => {
  expect((await send(api, "GET", "/load-test/stats")).status).toBe(401);
  expect((await send(api, "GET", "/load-test/stats", "a-guess")).status).toBe(401);
});

test("the load-test key makes a teacher whose account works like any other", async () => {
  const token = await newTeacher(api, KEY);
  expect((await api.call("GET", "/teacher", token)).status).toBe(200);
});

test("a wrong load-test key makes no teacher at all", async () => {
  expect((await send(api, "POST", "/teachers", "a-guess")).status).toBe(401);
});

/** A student in a new class hands in one problem. Returns the problem's prompt. */
async function handIn(loadTestKey?: string) {
  const prompt = `Solve ${crypto.randomUUID()}`;
  const problem = { prompt, answer: "5", rubric: [{ description: "States 5", points: 1 }] };
  const draft = { title: "Load", problems: [problem] };
  const { joinCode } = await publishAssignment(api, draft, loadTestKey);
  const { studentId, problemIds } = await newStudent(api, joinCode, "Maya");
  await api.json("POST", `/student/problems/${problemIds[0]}/submission`, studentId, {
    blank: false,
    png: PNG,
  });
  return prompt;
}

test("the worker marks work from a load-test class, and only that work, for the simulated model", async () => {
  const loadTest = await handIn(KEY);
  const real = await handIn();
  const marked = new Map<string, boolean>();
  const grader = Grader.layerFake((request) => {
    marked.set(request.prompt, request.loadTest);
    return Effect.succeed(request.rubric.map(({ id }) => ({ id, probability: 0.9 })));
  });
  const worker = runtime.runFork(
    runWorker({ lookEvery: "50 millis" }).pipe(Effect.provide(grader)),
  );
  for (let tries = 0; tries < 200 && !(marked.has(loadTest) && marked.has(real)); tries++) {
    await Bun.sleep(25);
  }
  await runtime.runPromise(Fiber.interrupt(worker));

  expect(marked.get(loadTest)).toBe(true);
  expect(marked.get(real)).toBe(false);
});
