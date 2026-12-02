import { AssignmentDraft, MAX_POINTS, type WritingRequest } from "@autograder/shared";
import { Config, Context, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

const CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = "google/gemini-3.1-flash-lite";
const TIME_LIMIT = "30 seconds";

/** The model wrote nothing usable. */
export class WriterError extends Schema.TaggedError<WriterError>()("WriterError", {
  reason: Schema.String,
}) {}

const text = { type: "string" };
// The shape the model must answer in. It mirrors `AssignmentDraft`.
const DRAFT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "problems"],
  properties: {
    title: text,
    problems: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["prompt", "answer", "rubric"],
        properties: {
          prompt: text,
          answer: text,
          rubric: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["description", "points"],
              properties: { description: text, points: { type: "integer" } },
            },
          },
        },
      },
    },
  },
};

const RULES = [
  "You help a math teacher prepare an assignment that students answer by hand on a whiteboard.",
  "For every problem give the prompt, the correct final answer, and a grading rubric.",
  "A rubric has 2 to 4 criteria. Each criterion is one step or result that the student's written work either shows or does not show, worded so it can be checked by looking at the work.",
  `Each criterion is worth 1 to ${MAX_POINTS} whole points. Give more points to the steps that matter more.`,
  "Write math in plain text, such as 3x + 5 = 20 or x^2. Give the assignment a short title.",
].join("\n");

function instructions(request: WritingRequest): string {
  if (request.from === "topic") {
    return `Write ${request.count} problems on this topic: ${request.topic}`;
  }
  return `These are the teacher's own problems. Keep each one's wording and order, and add the answer and rubric. Do not add or drop problems.\n\n${request.text}`;
}

const ChatResponse = Schema.Struct({
  choices: Schema.NonEmptyArray(
    Schema.Struct({ message: Schema.Struct({ content: Schema.String }) }),
  ),
});
// What the model sends is checked against the same limits as a draft the teacher types.
const decodeDraft = Schema.decodeUnknownOption(Schema.fromJsonString(AssignmentDraft));

/** A student's whiteboard, for the model to describe to the teacher. */
export interface NoteRequest {
  readonly prompt: string;
  readonly png: Uint8Array;
}

const NOTE_RULES = [
  "You are shown a student's handwritten or typed work on a math problem.",
  "Tell the teacher in one short sentence what the student wrote: the steps taken and the answer reached.",
  "Describe only what is on the whiteboard. Do not grade it, praise it or correct it.",
].join("\n");
const NOTE_MAX_LENGTH = 240;

/** The words the app needs written: an assignment for a teacher to edit, and notes on work. */
export class Writer extends Context.Service<
  Writer,
  {
    readonly write: (request: WritingRequest) => Effect.Effect<AssignmentDraft, WriterError>;
    /** One sentence on what a student wrote, for the teacher. */
    readonly note: (request: NoteRequest) => Effect.Effect<string, WriterError>;
  }
>()("autograder/Writer") {
  /** The real model, through OpenRouter. Without a key every request fails; the API still runs. */
  static readonly layerOpenRouter = Layer.effect(
    Writer,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const key = yield* Config.option(Config.Redacted("OPENROUTER_API_KEY"));

      const write = Effect.fn(function* (request: WritingRequest) {
        if (Option.isNone(key)) return yield* new WriterError({ reason: "no key" });
        const response = yield* HttpClientRequest.post(CHAT_URL).pipe(
          HttpClientRequest.bearerToken(key.value),
          HttpClientRequest.bodyJsonUnsafe({
            model: MODEL,
            temperature: 0.4,
            response_format: {
              type: "json_schema",
              json_schema: { name: "assignment", strict: true, schema: DRAFT_JSON_SCHEMA },
            },
            messages: [
              { role: "system", content: RULES },
              { role: "user", content: instructions(request) },
            ],
          }),
          client.execute,
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(ChatResponse)),
          Effect.timeout(TIME_LIMIT),
          Effect.mapError(() => new WriterError({ reason: "no usable response" })),
        );
        const draft = decodeDraft(response.choices[0].message.content);
        if (Option.isNone(draft)) return yield* new WriterError({ reason: "draft out of limits" });
        return draft.value;
      });

      const note = Effect.fn(function* (request: NoteRequest) {
        if (Option.isNone(key)) return yield* new WriterError({ reason: "no key" });
        const image = `data:image/png;base64,${Buffer.from(request.png).toString("base64")}`;
        const response = yield* HttpClientRequest.post(CHAT_URL).pipe(
          HttpClientRequest.bearerToken(key.value),
          HttpClientRequest.bodyJsonUnsafe({
            model: MODEL,
            temperature: 0.2,
            max_tokens: 100,
            messages: [
              { role: "system", content: NOTE_RULES },
              {
                role: "user",
                content: [
                  { type: "text", text: `The problem: ${request.prompt}` },
                  { type: "image_url", image_url: { url: image } },
                ],
              },
            ],
          }),
          client.execute,
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(ChatResponse)),
          Effect.timeout(TIME_LIMIT),
          Effect.mapError(() => new WriterError({ reason: "no usable response" })),
        );
        const written = response.choices[0].message.content.trim().slice(0, NOTE_MAX_LENGTH);
        if (written === "") return yield* new WriterError({ reason: "empty note" });
        return written;
      });

      return Writer.of({ write, note });
    }),
  );

  static readonly layerLive = Writer.layerOpenRouter.pipe(Layer.provide(FetchHttpClient.layer));

  /** A stand-in that makes no model call, for tests. */
  static readonly layerFake = (
    write: (request: WritingRequest) => Effect.Effect<AssignmentDraft, WriterError>,
    note: (request: NoteRequest) => Effect.Effect<string, WriterError> = () =>
      Effect.succeed("The student wrote some work."),
  ) => Layer.succeed(Writer, Writer.of({ write, note }));
}
