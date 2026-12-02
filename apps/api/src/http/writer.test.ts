import { afterAll, expect, test } from "bun:test";
import type { AssignmentDraft, WritingRequest } from "@autograder/shared";
import { ConfigProvider, Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientResponse, HttpRouter, HttpServer } from "effect/http";
import { CoreLayer, Routes } from "../routes.ts";
import { WRITES_PER_HOUR } from "./assignments.ts";
import { Writer, WriterError } from "./writer.ts";

const draft: AssignmentDraft = {
  title: "Linear equations",
  problems: [
    {
      prompt: "Solve for x: 3x + 5 = 20",
      answer: "x = 5",
      rubric: [
        { description: "Subtracts 5 from both sides", points: 2 },
        { description: "States x = 5", points: 1 },
      ],
    },
  ],
};
const topic: WritingRequest = { from: "topic", topic: "Linear equations", count: 1 };

/** Runs the real writer against a stand-in for OpenRouter that replies with `content`. */
function write(request: WritingRequest, content: string, status = 200) {
  const sent: unknown[] = [];
  const client = HttpClient.make((httpRequest) => {
    if (httpRequest.body._tag === "Uint8Array") {
      sent.push(JSON.parse(new TextDecoder().decode(httpRequest.body.body)));
    }
    const reply = new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
    return Effect.succeed(HttpClientResponse.fromWeb(httpRequest, reply));
  });
  const layer = Writer.layerOpenRouter.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ OPENROUTER_API_KEY: "k" }))),
  );
  const result = Effect.gen(function* () {
    const writer = yield* Writer;
    return yield* writer.write(request);
  }).pipe(Effect.provide(layer), Effect.result, Effect.runPromise);
  return { result, sent };
}

test("from a topic, the writer asks for that many problems and returns the draft", async () => {
  const { result, sent } = write(topic, JSON.stringify(draft));
  expect(await result).toMatchObject({ _tag: "Success", success: draft });
  expect(sent[0]).toMatchObject({
    model: "google/gemini-3.1-flash-lite",
    response_format: { type: "json_schema" },
    messages: [
      { role: "system" },
      { role: "user", content: "Write 1 problems on this topic: Linear equations" },
    ],
  });
});

test("from the teacher's own problems, the writer is told to keep their wording", async () => {
  const { result, sent } = write(
    { from: "problems", text: "1) 3x + 5 = 20" },
    JSON.stringify(draft),
  );
  await result;
  expect(sent[0]).toMatchObject({
    messages: [
      { role: "system" },
      {
        role: "user",
        content: expect.stringMatching(/Keep each one's wording[\s\S]*1\) 3x \+ 5 = 20/),
      },
    ],
  });
});

test("a reply that is not a draft within the limits is an error, not a broken draft", async () => {
  const noRubric = { ...draft, problems: [{ ...draft.problems[0], rubric: [] }] };
  for (const content of ["not json", JSON.stringify(noRubric), JSON.stringify({ title: "x" })]) {
    expect(await write(topic, content).result).toMatchObject({ _tag: "Failure" });
  }
  expect(await write(topic, JSON.stringify(draft), 500).result).toMatchObject({ _tag: "Failure" });
});

test("a note is asked for with the problem and the whiteboard image, and comes back trimmed", async () => {
  const sent: unknown[] = [];
  const client = HttpClient.make((httpRequest) => {
    if (httpRequest.body._tag === "Uint8Array") {
      sent.push(JSON.parse(new TextDecoder().decode(httpRequest.body.body)));
    }
    const content = "  Subtracted 5 and stopped at 3x = 15.\n";
    const reply = new Response(JSON.stringify({ choices: [{ message: { content } }] }));
    return Effect.succeed(HttpClientResponse.fromWeb(httpRequest, reply));
  });
  const layer = Writer.layerOpenRouter.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ OPENROUTER_API_KEY: "k" }))),
  );
  const note = await Effect.gen(function* () {
    const writer = yield* Writer;
    return yield* writer.note({ prompt: "Solve for x", png: new Uint8Array([1, 2, 3]) });
  }).pipe(Effect.provide(layer), Effect.runPromise);

  expect(note).toBe("Subtracted 5 and stopped at 3x = 15.");
  expect(sent[0]).toMatchObject({
    model: "google/gemini-3.1-flash-lite",
    messages: [
      { role: "system" },
      {
        role: "user",
        content: [
          { type: "text", text: "The problem: Solve for x" },
          { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
        ],
      },
    ],
  });
});

// The endpoint, with a stand-in writer. These need the local Postgres: `bun run db:up`.

let fails = false;
const fake = Writer.layerFake(() => {
  if (fails) return Effect.fail(new WriterError({ reason: "test" }));
  return Effect.succeed(draft);
});
const { handler, dispose } = HttpRouter.toWebHandler(
  Routes.pipe(
    Layer.provide(Layer.mergeAll(CoreLayer, fake)),
    Layer.provide(HttpServer.layerServices),
  ),
);
afterAll(dispose);

async function ask(token: string | undefined, address: string, body: unknown = topic) {
  const headers = new Headers({ "Content-Type": "application/json", "X-Forwarded-For": address });
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
  return handler(
    new Request("http://localhost/assignments/write", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

async function teacher(): Promise<string> {
  const created = await handler(new Request("http://localhost/teachers", { method: "POST" }));
  return Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(await created.json())
    .token;
}

test("a teacher gets a draft to edit, and nothing is saved", async () => {
  const token = await teacher();
  const response = await ask(token, "10.0.0.1");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(draft);

  const list = await handler(
    new Request("http://localhost/assignments", { headers: { Authorization: `Bearer ${token}` } }),
  );
  expect(await list.json()).toEqual([]);
});

test("writing needs a teacher link, a topic and a sensible count", async () => {
  const token = await teacher();
  expect((await ask(undefined, "10.0.0.2")).status).toBe(401);
  expect((await ask(token, "10.0.0.2", { from: "topic", topic: "", count: 1 })).status).toBe(400);
  expect((await ask(token, "10.0.0.2", { from: "topic", topic: "x", count: 11 })).status).toBe(400);
});

test("when the model fails, the teacher is told to try again", async () => {
  const token = await teacher();
  fails = true;
  const response = await ask(token, "10.0.0.3");
  fails = false;
  expect(response.status).toBe(502);
});

test("one address can only ask so many times an hour, whichever teacher link it uses", async () => {
  for (let asked = 0; asked < WRITES_PER_HOUR; asked++) {
    expect((await ask(await teacher(), "10.0.0.4")).status).toBe(200);
  }
  expect((await ask(await teacher(), "10.0.0.4")).status).toBe(429);
  expect((await ask(await teacher(), "10.0.0.5")).status).toBe(200);
});
