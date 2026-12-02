import { expect, test } from "bun:test";
import { Effect, Fiber, Schema } from "effect";
import { Grader } from "../grading/grader.ts";
import { runWorker } from "../grading/worker.ts";
import {
  listen,
  newStudent,
  PNG,
  publishAssignment,
  startApi,
  startWorkerRuntime,
} from "../testing.ts";

// These tests need the local Postgres: `bun run db:up`.

const api = startApi();
const runtime = startWorkerRuntime();

/** A published two-problem assignment with Maya joined. */
async function classroom() {
  const problem = (prompt: string) => ({
    prompt,
    answer: "x = 5",
    rubric: [{ description: "States x = 5", points: 2 }],
  });
  const draft = { title: "Linear equations", problems: [problem("One"), problem("Two")] };
  const { token, id, joinCode } = await publishAssignment(api, draft);
  const { studentId, problemIds } = await newStudent(api, joinCode, "Maya");
  const [first, second] = problemIds;
  return { token, id, studentId, first: first ?? "", second: second ?? "" };
}

function submit(studentId: string, problemId: string, body: unknown) {
  return api.json("POST", `/student/problems/${problemId}/submission`, studentId, body);
}

test("a student's connection gets the score as soon as the worker has graded", async () => {
  const { studentId, first } = await classroom();
  const scores = await listen(api, "/student/scores", studentId);
  const worker = runtime.runFork(
    runWorker({ lookEvery: "1 minute" }).pipe(Effect.provide(Grader.layerFake())),
  );
  await submit(studentId, first, { blank: false, png: PNG });

  // The waiting state may or may not be seen first, depending on how fast the worker is.
  let latest = await scores.next();
  if (!Bun.deepEquals(latest, { problemId: first, state: "graded", score: 2 })) {
    expect(latest).toEqual({ problemId: first, state: "queued", score: null });
    latest = await scores.next();
  }
  expect(latest).toEqual({ problemId: first, state: "graded", score: 2 });
  await scores.close();
  await runtime.runPromise(Fiber.interrupt(worker));
});

test("a student who reconnects first gets every score they already have", async () => {
  const { studentId, first, second } = await classroom();
  await submit(studentId, first, { blank: true });

  const scores = await listen(api, "/student/scores", studentId);
  expect(await scores.next()).toEqual({ problemId: first, state: "graded", score: 0 });
  await submit(studentId, second, { blank: true });
  // The first score can arrive a second time, as the change itself, after the saved copy.
  let next = await scores.next();
  if (Bun.deepEquals(next, { problemId: first, state: "graded", score: 0 })) {
    next = await scores.next();
  }
  expect(next).toEqual({ problemId: second, state: "graded", score: 0 });
  await scores.close();
});

test("a student's connection carries no other student's scores", async () => {
  const maya = await classroom();
  const other = await classroom();
  const scores = await listen(api, "/student/scores", maya.studentId);
  await submit(other.studentId, other.first, { blank: true });
  await submit(maya.studentId, maya.first, { blank: true });

  expect(await scores.next()).toEqual({ problemId: maya.first, state: "graded", score: 0 });
  await scores.close();
});

test("the teacher's connection gets each submission in their assignment, and only theirs", async () => {
  const mine = await classroom();
  const other = await classroom();
  const grades = await listen(api, `/assignments/${mine.id}/grades`, mine.token);
  await submit(other.studentId, other.first, { blank: true });
  await submit(mine.studentId, mine.first, { blank: true });

  expect(await grades.next()).toMatchObject({
    studentId: mine.studentId,
    problemId: mine.first,
    state: "graded",
    score: 0,
    needsReview: false,
  });
  await grades.close();

  const denied = await api.call("GET", `/assignments/${other.id}/grades`, mine.token);
  expect(denied.status).toBe(404);
});

/** The next event that is not another report of the graded hand-in. */
async function afterRepeats(next: () => Promise<unknown>): Promise<unknown> {
  let event = await next();
  while (Bun.deepEquals(Object(event).state, "graded")) event = await next();
  return event;
}

test("when the teacher resets an attempt, the student and the report hear of it at once", async () => {
  const { token, id, studentId, first } = await classroom();
  const receipt = Schema.decodeUnknownSync(Schema.Struct({ submissionId: Schema.String }))(
    await submit(studentId, first, { blank: true }),
  );
  const scores = await listen(api, "/student/scores", studentId);
  const grades = await listen(api, `/assignments/${id}/grades`, token);
  expect(await scores.next()).toMatchObject({ state: "graded" });
  expect(await grades.next()).toMatchObject({ state: "graded" });

  const reset = await api.call(
    "POST",
    `/assignments/${id}/submissions/${receipt.submissionId}/reset`,
    token,
  );
  expect(reset.status).toBe(204);
  // The hand-in may be heard a second time first, if its announcement was still on its way.
  expect(await afterRepeats(scores.next)).toEqual({
    problemId: first,
    state: "reset",
    score: null,
  });
  expect(await afterRepeats(grades.next)).toMatchObject({ problemId: first, state: "reset" });
  await scores.close();
  await grades.close();
});

/** A worker whose model takes a moment, so the teacher can act while it is still grading. */
function slowWorker() {
  const slow = Grader.layerFake((request) =>
    Effect.sleep("300 millis").pipe(
      Effect.as(request.rubric.map((criterion) => ({ id: criterion.id, probability: 0.9 }))),
    ),
  );
  return runtime.runFork(runWorker({ lookEvery: "1 minute" }).pipe(Effect.provide(slow)));
}

/** Hands in work and returns once a worker is grading it. */
async function beingGraded() {
  const room = await classroom();
  const grades = await listen(api, `/assignments/${room.id}/grades`, room.token);
  const worker = slowWorker();
  const receipt = Schema.decodeUnknownSync(Schema.Struct({ submissionId: Schema.String }))(
    await submit(room.studentId, room.first, { blank: false, png: PNG }),
  );
  expect(await grades.next()).toMatchObject({ state: "queued" });
  const path = `/assignments/${room.id}/submissions/${receipt.submissionId}`;
  const state = async () =>
    Schema.decodeUnknownSync(Schema.Struct({ state: Schema.String }))(
      await api.json("GET", path, room.token),
    ).state;
  while ((await state()) !== "grading") await Bun.sleep(20);
  return { ...room, grades, worker, path };
}

test("a score the teacher sets while the model is still grading is not replaced by the model's", async () => {
  const { token, grades, worker, path } = await beingGraded();
  await api.json("POST", `${path}/score`, token, { score: 1 });
  expect(await grades.next()).toMatchObject({ state: "graded", score: 1 });

  await Bun.sleep(600);
  expect(await api.json("GET", path, token)).toMatchObject({ score: 1, overridden: true });
  await runtime.runPromise(Fiber.interrupt(worker));
  await grades.close();
});

test("an attempt reset while the model is still grading stays reset", async () => {
  const { token, studentId, first, grades, worker, path } = await beingGraded();
  expect((await api.call("POST", `${path}/reset`, token)).status).toBe(204);
  expect(await grades.next()).toMatchObject({ state: "reset" });

  await Bun.sleep(600);
  expect((await api.call("GET", path, token)).status).toBe(404);
  await runtime.runPromise(Fiber.interrupt(worker));
  // The student is free to hand the problem in again.
  expect(await submit(studentId, first, { blank: true })).toMatchObject({ state: "graded" });
  await grades.close();
});
