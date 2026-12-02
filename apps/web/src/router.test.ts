import { expect, test } from "bun:test";
import {
  editPath,
  homePath,
  joinPath,
  newPath,
  parseRoute,
  reportPath,
  sharePath,
  workPath,
} from "./router.ts";

test("every teacher page's address leads back to that page", () => {
  expect(parseRoute(homePath("tok"))).toEqual({ page: "home", token: "tok" });
  expect(parseRoute(newPath("tok"))).toEqual({ page: "new", token: "tok" });
  expect(parseRoute(editPath("tok", "a1"))).toEqual({ page: "edit", token: "tok", id: "a1" });
  expect(parseRoute(sharePath("tok", "a1"))).toEqual({ page: "share", token: "tok", id: "a1" });
  expect(parseRoute(reportPath("tok", "a1"))).toEqual({ page: "report", token: "tok", id: "a1" });
});

test("a student's address leads to their work", () => {
  expect(parseRoute(workPath("s1"))).toEqual({ page: "work", studentId: "s1" });
});

test("the join address carries a whole code, or none", () => {
  expect(parseRoute(joinPath())).toEqual({ page: "join", code: undefined });
  expect(parseRoute(joinPath("419946"))).toEqual({ page: "join", code: "419946" });
  expect(parseRoute("#/j/41994")).toEqual({ page: "join", code: undefined });
});

test("an address with no teacher link shows the landing page", () => {
  expect(parseRoute("")).toEqual({ page: "landing" });
  expect(parseRoute("#/t/")).toEqual({ page: "landing" });
  expect(parseRoute("#/elsewhere")).toEqual({ page: "landing" });
});
