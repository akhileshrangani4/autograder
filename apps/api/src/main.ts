import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { logFailures } from "./http/request-log.ts";
import { AppLayer, Cors, Routes } from "./routes.ts";

const ServerLayer = BunHttpServer.layerConfig({
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});

HttpRouter.serve(Layer.mergeAll(Routes, Cors), {
  disableLogger: true,
  middleware: logFailures,
}).pipe(Layer.provide(AppLayer), Layer.provide(ServerLayer), Layer.launch, BunRuntime.runMain);
