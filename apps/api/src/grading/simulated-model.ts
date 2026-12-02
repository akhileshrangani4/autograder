// A stand-in for the grading model, for load tests. It answers in about the time the real
// model takes and can be told to misbehave. Pure: the caller supplies the random numbers.

/**
 * How long liquid/d1.3-ultra took over 30 real grading calls, as [share of calls, milliseconds].
 * Half answered within 796 ms and the slowest took 3.9 s.
 */
const REAL_TIMES: readonly (readonly [number, number])[] = [
  [0, 491],
  [0.1, 542],
  [0.25, 646],
  [0.5, 796],
  [0.75, 1484],
  [0.9, 1770],
  [0.95, 2016],
  [1, 3943],
];

/** A response time drawn from the real model's spread. `roll` is a random number from 0 to 1. */
export function responseTimeMs(roll: number): number {
  for (let index = 1; index < REAL_TIMES.length; index++) {
    const [fromShare, fromMs] = REAL_TIMES[index - 1] ?? [0, 0];
    const [toShare, toMs] = REAL_TIMES[index] ?? [1, 0];
    if (roll <= toShare) {
      const along = (roll - fromShare) / (toShare - fromShare);
      return Math.round(fromMs + along * (toMs - fromMs));
    }
  }
  return REAL_TIMES.at(-1)?.[1] ?? 0;
}

/** What share of calls go wrong, each from 0 to 1. */
export type Faults = {
  /** Answered at once with "too many requests", which the worker tries again. */
  readonly rateLimited: number;
  /** Never answered, so the worker's time limit cuts the call off. */
  readonly timedOut: number;
  /** Answered, but three times slower than drawn. */
  readonly slow: number;
};

export const noFaults: Faults = { rateLimited: 0, timedOut: 0, slow: 0 };

const SLOW_FACTOR = 3;
const RATE_LIMIT_REPLY_MS = 80;

export type Simulated =
  | { readonly kind: "answer"; readonly afterMs: number }
  | { readonly kind: "rateLimited"; readonly afterMs: number }
  | { readonly kind: "hang" };

/** What one simulated call does. `fate` and `roll` are random numbers from 0 to 1. */
export function simulate(faults: Faults, fate: number, roll: number): Simulated {
  if (fate < faults.rateLimited) return { kind: "rateLimited", afterMs: RATE_LIMIT_REPLY_MS };
  if (fate < faults.rateLimited + faults.timedOut) return { kind: "hang" };
  const afterMs = responseTimeMs(roll);
  if (fate < faults.rateLimited + faults.timedOut + faults.slow) {
    return { kind: "answer", afterMs: afterMs * SLOW_FACTOR };
  }
  return { kind: "answer", afterMs };
}
