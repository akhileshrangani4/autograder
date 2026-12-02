import { Api } from "@autograder/shared";
import { Config, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Changes } from "./data/changes.ts";
import { Db } from "./data/database.ts";
import { ImageStore } from "./data/image-store.ts";
import { LiveUpdates } from "./data/live.ts";
import { AssignmentsHandlers } from "./http/assignments.ts";
import { ClassListsHandlers } from "./http/class-lists.ts";
import { JoinHandlers } from "./http/join.ts";
import { LoadTestHandlers } from "./http/load-test.ts";
import { ReviewHandlers } from "./http/review.ts";
import { StudentHandlers } from "./http/students.ts";
import { SystemHandlers } from "./http/system.ts";
import { TeachersHandlers } from "./http/teachers.ts";
import { Writer } from "./http/writer.ts";

/** Every HTTP route, still needing a database and an HTTP server to run on. */
export const Routes = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([
    SystemHandlers,
    TeachersHandlers,
    AssignmentsHandlers,
    ReviewHandlers,
    ClassListsHandlers,
    JoinHandlers,
    StudentHandlers,
    LoadTestHandlers,
  ]),
);

const Stores = Layer.mergeAll(Db.layerMigrated, Changes.layer, ImageStore.layerDisk);

/** Everything the routes need except the AI writer, which tests replace with a stand-in. */
export const CoreLayer = Layer.provideMerge(LiveUpdates.layer, Stores);

/** What the routes need to run. */
export const AppLayer = Layer.mergeAll(CoreLayer, Writer.layerLive);

/**
 * Lets the web app, which is served from another address, call the API from a browser.
 * `WEB_ORIGIN` is that address.
 */
export const Cors = Layer.unwrap(
  Effect.gen(function* () {
    const origin = yield* Config.String("WEB_ORIGIN").pipe(
      Config.withDefault("http://localhost:5173"),
    );
    return HttpRouter.cors({
      allowedOrigins: [origin],
      allowedMethods: ["GET", "POST", "PUT"],
      allowedHeaders: ["Authorization", "Content-Type"],
      maxAge: 3600,
    });
  }),
);
