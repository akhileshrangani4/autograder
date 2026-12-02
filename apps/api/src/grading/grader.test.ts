import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Fiber, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { type GradeRequest, Grader } from "./grader.ts";

const request: GradeRequest = {
  prompt: "Solve for x: 3x + 5 = 20",
  answer: "x = 5",
  rubric: [
    { id: "first", description: "Subtracts 5 from both sides", points: 2 },
    { id: "second", description: "States x = 5", points: 1 },
  ],
  png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  loadTest: false,
};

type Sent = { url: string; authorization: string | undefined; body: unknown };

/** Runs the real grader against a stand-in for OpenRouter that always gives `reply`. */
function ask(reply: () => Response) {
  const sent: Sent[] = [];
  const client = HttpClient.make((httpRequest, url) => {
    let body: unknown;
    if (httpRequest.body._tag === "Uint8Array") {
      body = JSON.parse(new TextDecoder().decode(httpRequest.body.body));
    }
    sent.push({ url: url.toString(), authorization: httpRequest.headers["authorization"], body });
    return Effect.succeed(HttpClientResponse.fromWeb(httpRequest, reply()));
  });
  const layer = Grader.layerOpenRouter.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ OPENROUTER_API_KEY: "k" }))),
  );
  const result = Effect.gen(function* () {
    const grader = yield* Grader;
    return yield* grader.ask(request);
  }).pipe(Effect.provide(layer), Effect.result, Effect.runPromise);
  return { result, sent };
}

function json(status: number, body: unknown): () => Response {
  return () => new Response(JSON.stringify(body), { status });
}

test("the grader sends the problem, the answer, the image and one question per criterion", async () => {
  const { result, sent } = ask(json(200, { answers: { c0: { noul: 0.9 }, c1: { noul: 0.2 } } }));
  await result;

  expect(sent).toHaveLength(1);
  expect(sent[0]?.url).toBe("https://openrouter.ai/api/alpha/decisions");
  expect(sent[0]?.authorization).toBe("Bearer k");
  expect(sent[0]?.body).toMatchObject({
    model: "liquid/d1.3-ultra",
    state: [
      expect.stringContaining("Problem: Solve for x: 3x + 5 = 20\nCorrect answer: x = 5"),
      { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw==" } },
    ],
    questions: {
      c0: { type: "noul", instructions: expect.stringContaining("Subtracts 5 from both sides") },
      c1: { type: "noul", instructions: expect.stringContaining("States x = 5") },
    },
  });
});

test("the grader returns one probability per criterion, under the criterion's own id", async () => {
  const { result } = ask(json(200, { answers: { c0: { noul: 0.9 }, c1: { noul: 0.2 } } }));
  expect(await result).toMatchObject({
    _tag: "Success",
    success: [
      { id: "first", probability: 0.9 },
      { id: "second", probability: 0.2 },
    ],
  });
});

test("a rate limit or a server error can be tried again", async () => {
  for (const status of [429, 500, 503]) {
    const { result } = ask(json(status, {}));
    expect(await result).toMatchObject({ _tag: "Failure", failure: { retryable: true } });
  }
});

test("a refused request is not tried again", async () => {
  for (const status of [400, 401, 422]) {
    const { result } = ask(json(status, {}));
    expect(await result).toMatchObject({ _tag: "Failure", failure: { retryable: false } });
  }
});

test("a reply that leaves out a criterion, or cannot be read, can be tried again", async () => {
  const missing = ask(json(200, { answers: { c0: { noul: 0.9 } } }));
  expect(await missing.result).toMatchObject({ _tag: "Failure", failure: { retryable: true } });
  const garbled = ask(() => new Response("not json", { status: 200 }));
  expect(await garbled.result).toMatchObject({ _tag: "Failure", failure: { retryable: true } });
});

test("the fake grader says every criterion is met and calls nothing", async () => {
  const answers = await Effect.gen(function* () {
    const grader = yield* Grader;
    return yield* grader.ask(request);
  }).pipe(Effect.provide(Grader.layerFake()), Effect.runPromise);
  expect(answers).toEqual([
    { id: "first", probability: 0.9 },
    { id: "second", probability: 0.9 },
  ]);
});

/** Asks the routed grader, with a stand-in for the real model that counts how often it is asked. */
async function askRouted(loadTest: boolean) {
  let realCalls = 0;
  const real = Grader.layerFake((asked) => {
    realCalls++;
    return Effect.succeed(asked.rubric.map((criterion) => ({ id: criterion.id, probability: 1 })));
  });
  const answers = await Effect.gen(function* () {
    const grader = yield* Grader;
    const asking = yield* Effect.forkChild(grader.ask({ ...request, loadTest }));
    // The simulated model takes as long as the real one, so the test moves the clock on.
    yield* TestClock.adjust("5 seconds");
    return yield* Fiber.join(asking);
  }).pipe(
    Effect.provide(Grader.layerRouted.pipe(Layer.provide(real))),
    Effect.provide(TestClock.layer()),
    Effect.runPromise,
  );
  return { answers, realCalls };
}

test("work from a load-test class is graded without asking the real model", async () => {
  const { answers, realCalls } = await askRouted(true);
  expect(realCalls).toBe(0);
  expect(answers.map((answer) => answer.id)).toEqual(["first", "second"]);
});

test("work from a real class always goes to the real model", async () => {
  const { answers, realCalls } = await askRouted(false);
  expect(realCalls).toBe(1);
  expect(answers).toEqual([
    { id: "first", probability: 1 },
    { id: "second", probability: 1 },
  ]);
});
