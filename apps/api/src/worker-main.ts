import { BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { Changes } from "./data/changes.ts";
import { Db } from "./data/database.ts";
import { ImageStore } from "./data/image-store.ts";
import { Grader } from "./grading/grader.ts";
import { runWorker } from "./grading/worker.ts";

// The grading worker. It always uses the real model and will not start without its key.
const WorkerLayer = Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk, Grader.layerLive);

runWorker().pipe(Effect.provide(WorkerLayer), BunRuntime.runMain);
