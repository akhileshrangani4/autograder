import { expect, test } from "bun:test";
import { allow, type Uses } from "./hourly-limit.ts";

const MINUTE = 60 * 1000;

test("a key may act up to the limit within an hour, and no more", () => {
  const uses: Uses = new Map();
  expect(allow(uses, "a", 2, 0)).toBe(true);
  expect(allow(uses, "a", 2, 10 * MINUTE)).toBe(true);
  expect(allow(uses, "a", 2, 20 * MINUTE)).toBe(false);
});

test("a use stops counting once it is an hour old", () => {
  const uses: Uses = new Map();
  allow(uses, "a", 2, 0);
  allow(uses, "a", 2, 30 * MINUTE);
  expect(allow(uses, "a", 2, 59 * MINUTE)).toBe(false);
  expect(allow(uses, "a", 2, 61 * MINUTE)).toBe(true);
});

test("a refused try does not count, and each key is counted on its own", () => {
  const uses: Uses = new Map();
  allow(uses, "a", 1, 0);
  expect(allow(uses, "a", 1, 1)).toBe(false);
  expect(allow(uses, "b", 1, 1)).toBe(true);
  expect(allow(uses, "a", 1, 61 * MINUTE)).toBe(true);
});
