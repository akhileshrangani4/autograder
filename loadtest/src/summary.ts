// Turns what a run recorded into the numbers it reports. Pure.

/** What happened to one handed-in problem. Times are milliseconds. */
export type Outcome = {
  readonly classIndex: number;
  readonly student: string;
  readonly problem: number;
  /** When the submit was sent, from the start of the run. */
  readonly sentAtMs: number;
  /** How long the API took to say the work was saved. Null if it never did. */
  readonly ackMs: number | null;
  /** From sending the work to the score showing on the student's connection. Null if it never did. */
  readonly scoreMs: number | null;
  /** How the student's connection last reported it. */
  readonly state: "graded" | "failed" | "none";
  /** How many times the submit was sent. More than 1 means it was tried again. */
  readonly attempts: number;
  readonly submissionId: string | null;
};

/** The waiting work at one moment of the run. */
export type Sample = { readonly atMs: number; readonly queued: number; readonly grading: number };

/** How the server says each submission ended, by submission id, read after the run. */
export type Audit = ReadonlyMap<string, string>;

export type Spread = {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
};

export type Summary = {
  readonly submissions: number;
  /** The API confirmed the work was saved. */
  readonly saved: number;
  /** Never confirmed, after every retry. */
  readonly notSaved: number;
  readonly retries: number;
  readonly graded: number;
  /** The model could not grade it, so the teacher grades it by hand. */
  readonly failedToGrade: number;
  /** Saved and scored on the server, but the student's connection never showed it in time. */
  readonly notShown: number;
  /** Confirmed as saved, but neither the server's record nor the student ever showed it finished. This must be 0. */
  readonly lost: number;
  readonly saveMs: Spread | null;
  readonly submitToScoreMs: Spread | null;
  readonly peakQueued: number;
  readonly peakGrading: number;
};

/** The value below which `share` of the sorted numbers fall. */
export function percentile(sorted: readonly number[], share: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function spread(values: readonly number[]): Spread | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.at(-1) ?? 0,
  };
}

const FINISHED = new Set(["graded", "failed"]);

export function summarize(
  outcomes: readonly Outcome[],
  samples: readonly Sample[],
  audit: Audit,
): Summary {
  const saveTimes: number[] = [];
  const scoreTimes: number[] = [];
  let retries = 0;
  let graded = 0;
  let failedToGrade = 0;
  let notShown = 0;
  let lost = 0;
  for (const outcome of outcomes) {
    retries += outcome.attempts - 1;
    if (outcome.ackMs === null || outcome.submissionId === null) continue;
    saveTimes.push(outcome.ackMs);
    // The server's own record decides. If the report could not be read for this one, a final
    // state that the student's connection showed is proof enough that it was not lost.
    let ended = audit.get(outcome.submissionId) ?? "missing";
    if (!FINISHED.has(ended)) ended = outcome.state;
    if (!FINISHED.has(ended)) {
      lost++;
      continue;
    }
    if (ended === "graded") graded++;
    if (ended === "failed") failedToGrade++;
    if (outcome.scoreMs === null) {
      notShown++;
      continue;
    }
    scoreTimes.push(outcome.scoreMs);
  }
  return {
    submissions: outcomes.length,
    saved: saveTimes.length,
    notSaved: outcomes.length - saveTimes.length,
    retries,
    graded,
    failedToGrade,
    notShown,
    lost,
    saveMs: spread(saveTimes),
    submitToScoreMs: spread(scoreTimes),
    peakQueued: Math.max(0, ...samples.map((sample) => sample.queued)),
    peakGrading: Math.max(0, ...samples.map((sample) => sample.grading)),
  };
}

function line(label: string, value: Spread | null): string {
  if (value === null) return `${label}  no data`;
  const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
  return `${label}  p50 ${seconds(value.p50)}   p95 ${seconds(value.p95)}   p99 ${seconds(value.p99)}   max ${seconds(value.max)}`;
}

/** The summary as the few lines printed at the end of a run. */
export function render(summary: Summary): string {
  return [
    `Submissions sent      ${summary.submissions}`,
    `Saved by the API      ${summary.saved}   (not saved: ${summary.notSaved}, retries: ${summary.retries})`,
    `Graded                ${summary.graded}   (could not grade: ${summary.failedToGrade})`,
    `Lost                  ${summary.lost}`,
    `Score never shown     ${summary.notShown}`,
    line("Save              ", summary.saveMs),
    line("Submit to score   ", summary.submitToScoreMs),
    `Most waiting at once  ${summary.peakQueued} queued, ${summary.peakGrading} being graded`,
  ].join("\n");
}
