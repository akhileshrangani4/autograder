import { expect, test } from "bun:test";
import type { Mark } from "@autograder/shared";
import { boardsToOpen } from "./kept-boards.ts";

const OLD: Mark[] = [{ kind: "text", at: { x: 1, y: 1 }, text: "x = 4" }];
const NEW: Mark[] = [{ kind: "text", at: { x: 1, y: 1 }, text: "x = 5" }];

test("work the server never received is opened from this browser", () => {
  const boards = boardsToOpen([], new Map([["p1", { marks: NEW, basedOn: null }]]));
  expect(boards.get("p1")).toEqual({ marks: NEW, savedAt: null, unsent: true });
});

test("work drawn after the last save the server has is opened from this browser", () => {
  const server = [{ problemId: "p1", marks: OLD, savedAt: 100 }];
  const boards = boardsToOpen(server, new Map([["p1", { marks: NEW, basedOn: 100 }]]));
  expect(boards.get("p1")).toEqual({ marks: NEW, savedAt: 100, unsent: true });
});

test("when another device saved later, the server's copy is opened", () => {
  const server = [{ problemId: "p1", marks: NEW, savedAt: 200 }];
  const boards = boardsToOpen(server, new Map([["p1", { marks: OLD, basedOn: 100 }]]));
  expect(boards.get("p1")).toEqual({ marks: NEW, savedAt: 200, unsent: false });
});

test("with nothing kept in this browser, the server's copies are opened", () => {
  const server = [{ problemId: "p1", marks: OLD, savedAt: 100 }];
  expect(boardsToOpen(server, new Map()).get("p1")).toEqual({
    marks: OLD,
    savedAt: 100,
    unsent: false,
  });
});
