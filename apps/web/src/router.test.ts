import { expect, test } from "bun:test";
import { editPath, homePath, newPath, parseRoute, sharePath, workPath } from "./router.ts";

test("every teacher page's address leads back to that page", () => {
  expect(parseRoute(homePath("tok"))).toEqual({ page: "home", token: "tok" });
  expect(parseRoute(newPath("tok"))).toEqual({ page: "new", token: "tok" });
  expect(parseRoute(editPath("tok", "a1"))).toEqual({ page: "edit", token: "tok", id: "a1" });
  expect(parseRoute(sharePath("tok", "a1"))).toEqual({ page: "share", token: "tok", id: "a1" });
});

test("a student's address leads to their work", () => {
  expect(parseRoute(workPath("s1"))).toEqual({ page: "work", studentId: "s1" });
});

test("an address with no teacher link shows the landing page", () => {
  expect(parseRoute("")).toEqual({ page: "landing" });
  expect(parseRoute("#/t/")).toEqual({ page: "landing" });
  expect(parseRoute("#/elsewhere")).toEqual({ page: "landing" });
});
