import { type Draft, type Mark, Marks } from "@autograder/shared";
import { Schema } from "effect";

// The copy of a whiteboard that this browser keeps until the server has it. Pure.

/**
 * A whiteboard kept in this browser. `basedOn` is the save time of the server's copy that the
 * browser last knew of, or null when the server had none.
 */
export const Kept = Schema.Struct({ marks: Marks, basedOn: Schema.NullOr(Schema.Number) });
export type Kept = typeof Kept.Type;

export interface Board {
  readonly marks: readonly Mark[];
  /** The save time of the server's copy, or null when the server has none. */
  readonly savedAt: number | null;
  /** True when the server does not have these marks yet. */
  readonly unsent: boolean;
}

/**
 * The whiteboards to open with. The browser's copy wins only when the server's copy has not
 * changed since the browser last saw it. Otherwise another device saved later, and that wins.
 */
export function boardsToOpen(
  server: readonly Draft[],
  kept: ReadonlyMap<string, Kept>,
): Map<string, Board> {
  const boards = new Map<string, Board>();
  for (const draft of server) {
    boards.set(draft.problemId, { marks: draft.marks, savedAt: draft.savedAt, unsent: false });
  }
  for (const [problemId, mine] of kept) {
    const savedAt = boards.get(problemId)?.savedAt ?? null;
    if (savedAt === mine.basedOn)
      boards.set(problemId, { marks: mine.marks, savedAt, unsent: true });
  }
  return boards;
}
