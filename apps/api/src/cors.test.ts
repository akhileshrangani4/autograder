import { afterAll, expect, test } from "bun:test";
import { Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { AppLayer, Cors, Routes } from "./routes.ts";

// These tests need the local Postgres: `bun run db:up`.

const WEB = "http://localhost:5173";
const { handler, dispose } = HttpRouter.toWebHandler(
  Layer.mergeAll(Routes, Cors).pipe(
    Layer.provide(AppLayer),
    Layer.provide(HttpServer.layerServices),
  ),
);
afterAll(dispose);

test("a browser on the web app's address is cleared to send a teacher's request", async () => {
  const preflight = await handler(
    new Request("http://localhost/assignments", {
      method: "OPTIONS",
      headers: {
        Origin: WEB,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    }),
  );
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-origin")).toBe(WEB);
  expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
    "authorization",
  );
});

test("a refused request can still be read by the web app, so it can say what went wrong", async () => {
  const refused = await handler(
    new Request("http://localhost/assignments", { headers: { Origin: WEB } }),
  );
  expect(refused.status).toBe(401);
  expect(refused.headers.get("access-control-allow-origin")).toBe(WEB);
});

test("a page on any other address is not cleared", async () => {
  const response = await handler(
    new Request("http://localhost/health", { headers: { Origin: "http://elsewhere.example" } }),
  );
  expect(response.headers.get("access-control-allow-origin")).not.toBe("http://elsewhere.example");
});
