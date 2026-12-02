import { Api } from "@autograder/shared";
import { Config, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { AssignmentsHandlers } from "./assignments.ts";
import { Changes } from "./changes.ts";
import { ClassListsHandlers } from "./class-lists.ts";
import { Db } from "./database.ts";
import { ImageStore } from "./image-store.ts";
import { LiveUpdates } from "./live.ts";
import { ReviewHandlers } from "./review.ts";
import { JoinHandlers, StudentHandlers } from "./students.ts";
import { SystemHandlers } from "./system.ts";
import { TeachersHandlers } from "./teachers.ts";
import { Writer } from "./writer.ts";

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
  ]),
);

const Stores = Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk);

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
