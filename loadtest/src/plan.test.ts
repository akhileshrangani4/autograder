import { expect, test } from "bun:test";
import { burstPlan, dayPlan, peakPerSecond, SETTLE_MS, seeded } from "./plan.ts";

const day = {
  classes: 34,
  classSize: 30,
  problems: 8,
  startWindowMs: 300_000,
  arriveOverMs: 30_000,
  thinkMinMs: 20_000,
  thinkMaxMs: 90_000,
};

test("the same seed plans the same run, and another seed a different one", () => {
  expect(dayPlan(day, seeded(1))).toEqual(dayPlan(day, seeded(1)));
  expect(dayPlan(day, seeded(1))).not.toEqual(dayPlan(day, seeded(2)));
});

test("a testing day has every student hand in every problem, each after time to think", () => {
  const plan = dayPlan(day, seeded(1));
  expect(plan).toHaveLength(34 * 30);
  for (const student of plan) {
    expect(student.submitAtMs).toHaveLength(8);
    let before = student.joinAtMs;
    for (const at of student.submitAtMs) {
      expect(at - before).toBeGreaterThanOrEqual(20_000);
      expect(at - before).toBeLessThanOrEqual(90_000);
      before = at;
    }
  }
});

test("students in one class have different names, so each can join", () => {
  const plan = dayPlan({ ...day, classes: 1 }, seeded(1));
  expect(new Set(plan.map((student) => student.name)).size).toBe(30);
});

test("the worst case has everyone join first, then hand in one problem inside the window", () => {
  const shape = { classes: 34, classSize: 30, joinWindowMs: 20_000, burstWindowMs: 10_000 };
  const plan = burstPlan(shape, seeded(1));
  expect(plan).toHaveLength(1020);
  for (const student of plan) {
    expect(student.joinAtMs).toBeLessThanOrEqual(20_000);
    expect(student.submitAtMs).toHaveLength(1);
    expect(student.submitAtMs[0]).toBeGreaterThanOrEqual(20_000 + SETTLE_MS);
    expect(student.submitAtMs[0]).toBeLessThanOrEqual(20_000 + SETTLE_MS + 10_000);
  }
});

test("the busiest second counts the submissions that share it", () => {
  const student = (submitAtMs: number[]) => ({ classIndex: 0, name: "A", joinAtMs: 0, submitAtMs });
  expect(peakPerSecond([student([100, 900, 1100]), student([950, 5000])])).toBe(3);
  expect(peakPerSecond([])).toBe(0);
});
