import type { StudentScore } from "@autograder/shared";

// Where a student stands in an assignment. Pure.

export type Scores = ReadonlyMap<string, StudentScore>;

/**
 * The next problem to show after `from`: the first later one not handed in, else the first
 * earlier one. Undefined when every problem has been handed in.
 */
export function nextOpen(ids: readonly string[], scores: Scores, from: number): number | undefined {
  const order = [...ids.keys()].slice(from + 1).concat([...ids.keys()].slice(0, from + 1));
  return order.find((index) => !scores.has(ids[index] ?? ""));
}

/**
 * Where to take a student when the teacher reopens a problem: to that problem, unless the
 * student is in the middle of one they have not handed in. Undefined means stay put.
 */
export function afterReopen(
  ids: readonly string[],
  scores: Scores,
  at: number,
  reopened: string,
): number | undefined {
  const index = ids.indexOf(reopened);
  if (index < 0) return undefined;
  if (!scores.has(ids[at] ?? "")) return undefined;
  return index;
}

/** What to say about a score. It never hints at the answer or at which step was missed. */
export function encouragement(score: number, points: number): string {
  if (score >= points) return "You nailed it.";
  if (score * 2 >= points) return "Good work. Most of it is there.";
  if (score > 0) return "You're part of the way there. Keep going.";
  return "That one was tough. On to the next.";
}

/** The points earned so far and the points graded so far, over graded problems only. */
export function total(
  problems: readonly { readonly id: string; readonly points: number }[],
  scores: Scores,
): { readonly earned: number; readonly outOf: number; readonly pending: number } {
  let earned = 0;
  let outOf = 0;
  let pending = 0;
  for (const problem of problems) {
    const score = scores.get(problem.id);
    if (score?.state === "graded" && score.score !== null) {
      earned += score.score;
      outOf += problem.points;
    } else {
      pending++;
    }
  }
  return { earned, outOf, pending };
}
