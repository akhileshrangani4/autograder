import { expect, test } from "bun:test";
import { allow, callerAddress, type Uses } from "./hourly-limit.ts";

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

test("the caller's address is the one the proxy set, which the caller cannot choose", () => {
  const headers = { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "10.0.0.1, 203.0.113.9" };
  expect(callerAddress(headers, "172.16.0.1")).toBe("203.0.113.9");
});

test("with no proxy, the address is the first forwarded one, then the connection's own", () => {
  expect(callerAddress({ "x-forwarded-for": "10.0.0.1, 10.0.0.2" }, "127.0.0.1")).toBe("10.0.0.1");
  expect(callerAddress({}, "127.0.0.1")).toBe("127.0.0.1");
  expect(callerAddress({}, undefined)).toBe("unknown");
});
