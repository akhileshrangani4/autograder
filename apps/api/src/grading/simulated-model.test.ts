import { expect, test } from "bun:test";
import { noFaults, responseTimeMs, simulate } from "./simulated-model.ts";

test("simulated response times follow the real model's spread", () => {
  expect(responseTimeMs(0)).toBe(491);
  expect(responseTimeMs(0.5)).toBe(796);
  expect(responseTimeMs(0.95)).toBe(2016);
  expect(responseTimeMs(1)).toBe(3943);
  // Half way between two measured points.
  expect(responseTimeMs(0.625)).toBe(1140);
});

test("with no faults every call is answered in a drawn time", () => {
  expect(simulate(noFaults, 0, 0.5)).toEqual({ kind: "answer", afterMs: 796 });
  expect(simulate(noFaults, 0.999, 0.5)).toEqual({ kind: "answer", afterMs: 796 });
});

test("faults take their share of calls: rate limits, then hangs, then slow answers", () => {
  const faults = { rateLimited: 0.1, timedOut: 0.1, slow: 0.1 };
  expect(simulate(faults, 0.05, 0.5)).toEqual({ kind: "rateLimited", afterMs: 80 });
  expect(simulate(faults, 0.15, 0.5)).toEqual({ kind: "hang" });
  expect(simulate(faults, 0.25, 0.5)).toEqual({ kind: "answer", afterMs: 2388 });
  expect(simulate(faults, 0.35, 0.5)).toEqual({ kind: "answer", afterMs: 796 });
});
