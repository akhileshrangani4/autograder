import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { DatabaseLayer } from "./database.ts";
import { Routes } from "./routes.ts";

const ServerLayer = BunHttpServer.layerConfig({
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});

HttpRouter.serve(Routes).pipe(
  Layer.provide(DatabaseLayer),
  Layer.provide(ServerLayer),
  Layer.launch,
  BunRuntime.runMain,
);
