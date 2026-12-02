import { afterAll, expect } from "bun:test";
import {
  Assignment,
  type AssignmentDraft,
  JoinedStudent,
  StudentAssignment,
} from "@autograder/shared";
import { Layer, ManagedRuntime, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Changes } from "./data/changes.ts";
import { Db } from "./data/database.ts";
import { ImageStore } from "./data/image-store.ts";
import { LOAD_TEST_HEADER } from "./http/load-test.ts";
import { AppLayer, Routes } from "./routes.ts";

// What the API tests share. Everything here needs the local Postgres: `bun run db:up`.

/** A 1x1 PNG, to hand in as a student's whiteboard. */
export const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type Method = "GET" | "POST" | "PUT";

/** The real routes, served to one test file without a network. */
export interface Api {
  /** Sends a request as it is, for one that needs headers of its own. */
  readonly handler: (request: Request) => Promise<Response>;
  /** Sends a request signed with `token`, if given, and with `body` as JSON, if given. */
  readonly call: (
    method: Method,
    path: string,
    token?: string,
    body?: unknown,
  ) => Promise<Response>;
  /** Like `call`, but expects a 200 and returns the parsed body. */
  readonly json: (method: Method, path: string, token?: string, body?: unknown) => Promise<unknown>;
}

/**
 * Serves the routes on what they run on in production, until the test file ends.
 * `services` replaces that, such as to put a stand-in in place of the AI writer.
 */
export function startApi(services = AppLayer): Api {
  const { handler, dispose } = HttpRouter.toWebHandler(
    Routes.pipe(Layer.provide(services), Layer.provide(HttpServer.layerServices)),
  );
  afterAll(dispose);

  const call: Api["call"] = (method, path, token, body) => {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
    const init: RequestInit = { method, headers };
    if (body !== undefined) init.body = JSON.stringify(body);
    return handler(new Request(`http://localhost${path}`, init));
  };
  const json: Api["json"] = async (method, path, token, body) => {
    const response = await call(method, path, token, body);
    expect(response.status).toBe(200);
    return response.json();
  };
  return { handler, call, json };
}

/** A new teacher's link token. With `loadTestKey`, the teacher is asked for with that key. */
export async function newTeacher(api: Api, loadTestKey?: string): Promise<string> {
  const headers = new Headers();
  if (loadTestKey !== undefined) headers.set(LOAD_TEST_HEADER, loadTestKey);
  const response = await api.handler(
    new Request("http://localhost/teachers", { method: "POST", headers }),
  );
  expect(response.status).toBe(200);
  const created: unknown = await response.json();
  return Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(created).token;
}

/** A new teacher saves `draft` and publishes it, so anyone with the join code can join. */
export async function publishAssignment(
  api: Api,
  draft: AssignmentDraft,
  loadTestKey?: string,
): Promise<{ token: string; id: string; joinCode: string }> {
  const token = await newTeacher(api, loadTestKey);
  const saved = await api.json("POST", "/assignments", token, draft);
  const { id } = Schema.decodeUnknownSync(Assignment)(saved);
  const published = await api.json("POST", `/assignments/${id}/publish`, token, {
    joinMode: "open",
  });
  const { joinCode } = Schema.decodeUnknownSync(Assignment)(published);
  if (joinCode === null) throw new Error("publish returned no join code");
  return { token, id, joinCode };
}

/** A student joins as `name` and reads the assignment, which lists its problems in order. */
export async function newStudent(
  api: Api,
  joinCode: string,
  name: string,
): Promise<{ studentId: string; problemIds: readonly string[] }> {
  const joined = await api.json("POST", `/join/${joinCode}`, undefined, { name, resume: false });
  const { studentId } = Schema.decodeUnknownSync(JoinedStudent)(joined);
  const assignment = await api.json("GET", "/student/assignment", studentId);
  const { problems } = Schema.decodeUnknownSync(StudentAssignment)(assignment);
  return { studentId, problemIds: problems.map((problem) => problem.id) };
}

/** Opens a held-open connection and hands back its events one at a time. */
export async function listen(api: Api, path: string, token: string) {
  const response = await api.call("GET", path, token);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error("The connection has no body");
  const decoder = new TextDecoder();
  let unread = "";
  const next = async (): Promise<unknown> => {
    while (true) {
      const end = unread.indexOf("\n\n");
      if (end >= 0) {
        const event = unread.slice(0, end);
        unread = unread.slice(end + 2);
        const data = event.split("\n").find((line) => line.startsWith("data:"));
        if (data !== undefined) return JSON.parse(data.slice(5));
        continue;
      }
      const chunk = await reader.read();
      if (chunk.done) throw new Error("The connection closed");
      unread += decoder.decode(chunk.value, { stream: true });
    }
  };
  return { next, close: () => reader.cancel() };
}

/** What the grading worker runs on, until the test file ends. */
export function startWorkerRuntime() {
  const runtime = ManagedRuntime.make(
    Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk),
  );
  afterAll(() => runtime.dispose());
  return runtime;
}
