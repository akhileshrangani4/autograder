import { afterAll, expect, test } from "bun:test";
import {
  Assignment,
  JoinedStudent,
  StudentAssignment,
  SubmissionReceipt,
} from "@autograder/shared";
import { eq } from "drizzle-orm";
import { Effect, Fiber, Layer, ManagedRuntime, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Changes } from "../data/changes.ts";
import { Db } from "../data/database.ts";
import { ImageStore } from "../data/image-store.ts";
import { submissions } from "../data/schema.ts";
import { AppLayer, Routes } from "../routes.ts";
import { type GradeRequest, Grader, GraderError } from "./grader.ts";
import type { Answer } from "./scoring.ts";
import { runWorker, type WorkerSettings } from "./worker.ts";

// These tests need the local Postgres: `bun run db:up`. The database is shared with other
// tests, so every test here looks only at its own submissions, found by a prompt nobody else has.

const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(Layer.provide(AppLayer), Layer.provide(HttpServer.layerServices)),
);
const runtime = ManagedRuntime.make(Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk));

afterAll(async () => {
  await dispose();
  await runtime.dispose();
});

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FAST: Partial<WorkerSettings> = { retryWait: "5 millis", lookEvery: "50 millis" };

type Ask = (request: GradeRequest) => Effect.Effect<readonly Answer[], GraderError>;

const allMet: Ask = (request) =>
  Effect.succeed(request.rubric.map((criterion) => ({ id: criterion.id, probability: 0.9 })));
const refused = Effect.fail(new GraderError({ reason: "refused", retryable: false }));
const busy = Effect.fail(new GraderError({ reason: "busy", retryable: true }));

async function call(method: string, path: string, token?: string, body?: unknown) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await handler(new Request(`http://localhost${path}`, init));
  expect(response.status).toBe(200);
  return response.json();
}

/** One student per name submits work for a problem with a prompt of its own. */
async function submitted(names: readonly string[] = ["Maya"]) {
  const prompt = `Solve ${crypto.randomUUID()}`;
  const { token } = Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(
    await call("POST", "/teachers"),
  );
  const draft = {
    title: "Linear equations",
    problems: [
      {
        prompt,
        answer: "x = 5",
        rubric: [
          { description: "Subtracts 5 from both sides", points: 2 },
          { description: "States x = 5", points: 1 },
        ],
      },
    ],
  };
  const { id } = Schema.decodeUnknownSync(Assignment)(
    await call("POST", "/assignments", token, draft),
  );
  const { joinCode } = Schema.decodeUnknownSync(Assignment)(
    await call("POST", `/assignments/${id}/publish`, token, { joinMode: "open" }),
  );
  const ids: string[] = [];
  for (const name of names) {
    const student = Schema.decodeUnknownSync(JoinedStudent)(
      await call("POST", `/join/${joinCode}`, undefined, { name, resume: false }),
    );
    const assignment = Schema.decodeUnknownSync(StudentAssignment)(
      await call("GET", "/student/assignment", student.studentId),
    );
    const receipt = Schema.decodeUnknownSync(SubmissionReceipt)(
      await call(
        "POST",
        `/student/problems/${assignment.problems[0]?.id}/submission`,
        student.studentId,
        { blank: false, png: PNG },
      ),
    );
    ids.push(receipt.submissionId);
  }
  return { prompt, ids };
}

function read(id: string) {
  return runtime.runPromise(
    Effect.gen(function* () {
      const db = yield* Db;
      const rows = yield* db
        .select({
          state: submissions.state,
          score: submissions.score,
          needsReview: submissions.needsReview,
          criteria: submissions.criteria,
        })
        .from(submissions)
        .where(eq(submissions.id, id));
      return rows[0];
    }),
  );
}

/** Waits until the submission is graded or failed, and returns it. */
async function settled(id: string) {
  for (let tries = 0; tries < 200; tries++) {
    const row = await read(id);
    if (row?.state === "graded" || row?.state === "failed") return row;
    await Bun.sleep(25);
  }
  throw new Error("The submission was never graded or failed");
}

function startWorker(ask: Ask, settings: Partial<WorkerSettings> = {}) {
  return runtime.runFork(
    runWorker({ ...FAST, ...settings }).pipe(Effect.provide(Grader.layerFake(ask))),
  );
}

function stop(...workers: readonly Fiber.Fiber<unknown, unknown>[]) {
  return runtime.runPromise(Effect.forEach(workers, Fiber.interrupt));
}

test("a queued submission is graded, with its score and which criteria were met", async () => {
  const { prompt, ids } = await submitted();
  const ask: Ask = (request) => {
    if (request.prompt !== prompt) return allMet(request);
    const [first, second] = request.rubric;
    return Effect.succeed([
      { id: first?.id ?? "", probability: 0.9 },
      { id: second?.id ?? "", probability: 0.4 },
    ]);
  };
  const worker = startWorker(ask);
  const row = await settled(ids[0] ?? "");
  await stop(worker);

  expect(row).toMatchObject({ state: "graded", score: 2, needsReview: true });
  expect(row.criteria?.map((criterion) => criterion.met)).toEqual([true, false]);
});

test("a submission the model refuses is marked failed after one call", async () => {
  const { prompt, ids } = await submitted();
  let calls = 0;
  const worker = startWorker((request) => {
    if (request.prompt !== prompt) return allMet(request);
    calls++;
    return refused;
  });
  const row = await settled(ids[0] ?? "");
  await stop(worker);

  expect(row).toMatchObject({ state: "failed", score: null });
  expect(calls).toBe(1);
});

test("a call that fails in a way that can pass is tried again, twice at most", async () => {
  const recovers = await submitted();
  const never = await submitted();
  const calls = new Map<string, number>();
  const worker = startWorker((request) => {
    const made = (calls.get(request.prompt) ?? 0) + 1;
    calls.set(request.prompt, made);
    if (request.prompt === never.prompt) return busy;
    if (request.prompt === recovers.prompt && made < 3) return busy;
    return allMet(request);
  });
  const recovered = await settled(recovers.ids[0] ?? "");
  const gaveUp = await settled(never.ids[0] ?? "");
  await stop(worker);

  expect(recovered).toMatchObject({ state: "graded", score: 3, needsReview: false });
  expect(gaveUp.state).toBe("failed");
  expect(calls.get(never.prompt)).toBe(3);
});

test("a model call that takes too long is cut off, and the submission fails", async () => {
  const { prompt, ids } = await submitted();
  const ask: Ask = (request) => {
    if (request.prompt !== prompt) return allMet(request);
    return Effect.never;
  };
  const worker = startWorker(ask, { callTimeLimit: "30 millis", retries: 1 });
  const row = await settled(ids[0] ?? "");
  await stop(worker);
  expect(row.state).toBe("failed");
});

test("two workers grade a class without either submission being graded twice", async () => {
  const names = Array.from({ length: 12 }, (_, index) => `Student ${index}`);
  const { prompt, ids } = await submitted(names);
  let calls = 0;
  const ask: Ask = (request) => {
    if (request.prompt === prompt) calls++;
    return allMet(request).pipe(Effect.delay("10 millis"));
  };
  const workers = [startWorker(ask, { inFlight: 3 }), startWorker(ask, { inFlight: 3 })];
  const rows = await Promise.all(ids.map(settled));
  await stop(...workers);

  expect(rows.every((row) => row.state === "graded")).toBe(true);
  expect(calls).toBe(12);
});

/** A model that never answers for one prompt, and counts how often it was asked. */
function hanging(prompt: string) {
  let calls = 0;
  const ask: Ask = (request) => {
    if (request.prompt !== prompt) return allMet(request);
    calls++;
    return Effect.never;
  };
  const untilCalled = async (times: number) => {
    while (calls < times) await Bun.sleep(10);
  };
  return { ask, untilCalled };
}

// A worker that will die keeps the long default, so it never takes its own work back.
const DOOMED = { callTimeLimit: "1 minute" } as const;
const RESCUER = { callTimeLimit: "1 minute", staleAfterMs: 100 } as const;

test("work held by a worker that died is graded by another worker", async () => {
  const { prompt, ids } = await submitted();
  const id = ids[0] ?? "";
  const model = hanging(prompt);

  const first = startWorker(model.ask, DOOMED);
  await model.untilCalled(1);
  await stop(first);
  expect((await read(id))?.state).toBe("grading");

  const second = startWorker(allMet, RESCUER);
  const row = await settled(id);
  await stop(second);
  expect(row).toMatchObject({ state: "graded", score: 3 });
});

test("work that two workers died holding is marked failed, not tried forever", async () => {
  const { prompt, ids } = await submitted();
  const model = hanging(prompt);

  const first = startWorker(model.ask, DOOMED);
  await model.untilCalled(1);
  await stop(first);
  const second = startWorker(model.ask, RESCUER);
  await model.untilCalled(2);
  await stop(second);

  const third = startWorker(allMet, RESCUER);
  const row = await settled(ids[0] ?? "");
  await stop(third);
  expect(row.state).toBe("failed");
});

test("saving a submission wakes the worker, without waiting for its next look", async () => {
  const worker = startWorker(allMet, { lookEvery: "1 minute" });
  // Time for the worker to clear what is already waiting and start listening.
  await Bun.sleep(300);
  const { ids } = await submitted();
  const row = await settled(ids[0] ?? "");
  await stop(worker);
  expect(row.state).toBe("graded");
});
