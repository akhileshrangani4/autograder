import { BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { Changes } from "./changes.ts";
import { Db } from "./database.ts";
import { Grader } from "./grader.ts";
import { ImageStore } from "./image-store.ts";
import { runWorker } from "./worker.ts";

// The grading worker. It always uses the real model and will not start without its key.
const WorkerLayer = Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk, Grader.layerLive);

runWorker().pipe(Effect.provide(WorkerLayer), BunRuntime.runMain);
