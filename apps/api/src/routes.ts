import { Api } from "@autograder/shared";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AssignmentsHandlers } from "./assignments.ts";
import { ClassListsHandlers } from "./class-lists.ts";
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
