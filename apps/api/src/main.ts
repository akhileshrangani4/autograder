import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { AppLayer, Cors, Routes } from "./routes.ts";

const ServerLayer = BunHttpServer.layerConfig({
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});

HttpRouter.serve(Layer.mergeAll(Routes, Cors)).pipe(
  Layer.provide(AppLayer),
  Layer.provide(ServerLayer),
  Layer.launch,
  BunRuntime.runMain,
);
