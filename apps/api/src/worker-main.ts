import { BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { Changes } from "./data/changes.ts";
import { Db } from "./data/database.ts";
import { ImageStore } from "./data/image-store.ts";
import { Grader } from "./grading/grader.ts";
import { runWorker } from "./grading/worker.ts";

// The grading worker. Real classes get the real model, and the worker will not start without
// its key. Classes made with the load-test key get the simulated model.
const WorkerLayer = Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk, Grader.layerLive);

runWorker().pipe(Effect.provide(WorkerLayer), BunRuntime.runMain);
