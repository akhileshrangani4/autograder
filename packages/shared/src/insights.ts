import { Schema } from "effect";

// What a class's graded work says about where students got stuck. Pure.

/** The rubric step that most students missed on one problem. */
export const MissedStep = Schema.Struct({
  problemId: Schema.String,
  criterionId: Schema.String,
  /** How many students' work did not show this step. */
  missed: Schema.Number,
  /** How many students' work was graded on this problem. */
  graded: Schema.Number,
});
export type MissedStep = typeof MissedStep.Type;

export const Insights = Schema.Array(MissedStep);
export type Insights = typeof Insights.Type;

/** One student's graded work on one problem. `criteria` is null for a blank submission. */
export interface GradedWork {
  readonly problemId: string;
  readonly criteria: readonly { readonly id: string; readonly met: boolean }[] | null;
}

/**
 * For each problem, the step most students missed. A blank submission misses every step. A
 * problem nobody has been graded on, or where nobody missed anything, is left out. When two
 * steps tie, the earlier one in the rubric is named.
 */
export function mostMissed(
  problems: readonly { readonly id: string; readonly rubric: readonly { readonly id: string }[] }[],
  work: readonly GradedWork[],
): MissedStep[] {
  const found: MissedStep[] = [];
  for (const problem of problems) {
    const graded = work.filter((item) => item.problemId === problem.id);
    let worst: MissedStep | undefined;
    for (const criterion of problem.rubric) {
      const missed = graded.filter((item) => !metIn(item, criterion.id)).length;
      if (missed > (worst?.missed ?? 0)) {
        worst = { problemId: problem.id, criterionId: criterion.id, missed, graded: graded.length };
      }
    }
    if (worst !== undefined) found.push(worst);
  }
  return found;
}

function metIn(work: GradedWork, criterionId: string): boolean {
  if (work.criteria === null) return false;
  return work.criteria.some((criterion) => criterion.id === criterionId && criterion.met);
}
