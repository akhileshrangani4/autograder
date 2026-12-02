// When each simulated student joins and hands in each problem. Pure: the caller supplies the
// random numbers, so the same seed gives the same run.

/** One student's part in a run. Times are milliseconds from the start of the run. */
export type StudentPlan = {
  readonly classIndex: number;
  readonly name: string;
  readonly joinAtMs: number;
  /** One entry per problem, in order. */
  readonly submitAtMs: readonly number[];
};

/** A source of random numbers from 0 to 1 that gives the same numbers for the same seed. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export type DayShape = {
  readonly classes: number;
  readonly classSize: number;
  readonly problems: number;
  /** Classes start at a random moment inside this window. */
  readonly startWindowMs: number;
  /** The students of a class arrive over this long after their class starts. */
  readonly arriveOverMs: number;
  /** A student takes between these two times on each problem. */
  readonly thinkMinMs: number;
  readonly thinkMaxMs: number;
};

/** A testing day: classes start at different times and each student works at their own pace. */
export function dayPlan(shape: DayShape, roll: () => number): StudentPlan[] {
  const students: StudentPlan[] = [];
  for (let classIndex = 0; classIndex < shape.classes; classIndex++) {
    const classStart = roll() * shape.startWindowMs;
    for (let seat = 0; seat < shape.classSize; seat++) {
      const joinAtMs = Math.round(classStart + roll() * shape.arriveOverMs);
      const submitAtMs: number[] = [];
      let at = joinAtMs;
      for (let problem = 0; problem < shape.problems; problem++) {
        at += Math.round(shape.thinkMinMs + roll() * (shape.thinkMaxMs - shape.thinkMinMs));
        submitAtMs.push(at);
      }
      students.push({ classIndex, name: `Student ${seat + 1}`, joinAtMs, submitAtMs });
    }
  }
  return students;
}

export type BurstShape = {
  readonly classes: number;
  readonly classSize: number;
  /** Everyone joins inside this window, before any work is handed in. */
  readonly joinWindowMs: number;
  /** Then everyone hands in one problem inside this window. */
  readonly burstWindowMs: number;
};

/** How long after the last join the burst begins, so every student is connected first. */
export const SETTLE_MS = 5000;

/** The worst case: every student hands in one problem inside a few seconds. */
export function burstPlan(shape: BurstShape, roll: () => number): StudentPlan[] {
  const burstStart = shape.joinWindowMs + SETTLE_MS;
  const students: StudentPlan[] = [];
  for (let classIndex = 0; classIndex < shape.classes; classIndex++) {
    for (let seat = 0; seat < shape.classSize; seat++) {
      students.push({
        classIndex,
        name: `Student ${seat + 1}`,
        joinAtMs: Math.round(roll() * shape.joinWindowMs),
        submitAtMs: [Math.round(burstStart + roll() * shape.burstWindowMs)],
      });
    }
  }
  return students;
}

/** The most submissions that fall inside any one second of the plan. */
export function peakPerSecond(students: readonly StudentPlan[]): number {
  const perSecond = new Map<number, number>();
  for (const student of students) {
    for (const at of student.submitAtMs) {
      const second = Math.floor(at / 1000);
      perSecond.set(second, (perSecond.get(second) ?? 0) + 1);
    }
  }
  return Math.max(0, ...perSecond.values());
}
