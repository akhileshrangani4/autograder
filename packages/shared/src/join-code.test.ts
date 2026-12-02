import { expect, test } from "bun:test";
import { formatJoinCode, parseJoinCode } from "./join-code.ts";

test("accepts a code typed with or without the space shown on the projector", () => {
  expect(parseJoinCode("419946")).toBe("419946");
  expect(parseJoinCode(" 419 946 ")).toBe("419946");
});

test("rejects anything that is not six digits", () => {
  expect(parseJoinCode("41994")).toBeUndefined();
  expect(parseJoinCode("4199467")).toBeUndefined();
  expect(parseJoinCode("41994a")).toBeUndefined();
  expect(parseJoinCode("")).toBeUndefined();
});

test("shows a code in two groups of three", () => {
  expect(formatJoinCode("419946")).toBe("419 946");
});
