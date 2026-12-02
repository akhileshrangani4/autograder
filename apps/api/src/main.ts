import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { AppLayer, Routes } from "./routes.ts";

const ServerLayer = BunHttpServer.layerConfig({
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});

HttpRouter.serve(Routes).pipe(
  Layer.provide(AppLayer),
  Layer.provide(ServerLayer),
  Layer.launch,
  BunRuntime.runMain,
);
