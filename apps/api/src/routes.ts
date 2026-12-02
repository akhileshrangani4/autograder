import { Api } from "@autograder/shared";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AssignmentsHandlers } from "./assignments.ts";
import { Changes } from "./changes.ts";
import { ClassListsHandlers } from "./class-lists.ts";
import { Db } from "./database.ts";
import { ImageStore } from "./image-store.ts";
import { LiveUpdates } from "./live.ts";
import { JoinHandlers, StudentHandlers } from "./students.ts";
import { SystemHandlers } from "./system.ts";
import { TeachersHandlers } from "./teachers.ts";

/** Every HTTP route, still needing a database and an HTTP server to run on. */
export const Routes = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([
    SystemHandlers,
    TeachersHandlers,
    AssignmentsHandlers,
    ClassListsHandlers,
    JoinHandlers,
    StudentHandlers,
  ]),
);

const Stores = Layer.mergeAll(Db.layer, Changes.layer, ImageStore.layerDisk);

/** What the routes need to run: the database, submission changes, and an image store. */
export const AppLayer = Layer.provideMerge(LiveUpdates.layer, Stores);
