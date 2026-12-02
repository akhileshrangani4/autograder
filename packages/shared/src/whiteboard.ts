import { Schema } from "effect";

// What a student has put on the whiteboard, as data. Positions are in board units, so a
// drawing looks the same on any screen. This is what is saved while a student is still working.

const Coordinate = Schema.Number.check(Schema.isFinite());

export const Point = Schema.Struct({ x: Coordinate, y: Coordinate });
export type Point = typeof Point.Type;

export const Mark = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["pen", "eraser"]), points: Schema.Array(Point) }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    at: Point,
    text: Schema.String.check(Schema.isMaxLength(60)),
  }),
]);
export type Mark = typeof Mark.Type;

/** The most points a saved whiteboard may hold across all its strokes. */
export const MAX_BOARD_POINTS = 20_000;

/** How many points the strokes of a whiteboard hold in all. Pure. */
export function countPoints(marks: readonly Mark[]): number {
  let points = 0;
  for (const mark of marks) {
    if (mark.kind !== "text") points += mark.points.length;
  }
  return points;
}

const smallEnough = Schema.makeFilter<readonly Mark[]>(
  (marks) => countPoints(marks) <= MAX_BOARD_POINTS,
  { description: `a whiteboard with at most ${MAX_BOARD_POINTS} points` },
);

export const Marks = Schema.Array(Mark).check(Schema.isMaxLength(1000), smallEnough);

/**
 * A whiteboard a student has not handed in yet. `savedAt` is the server's time of the save, in
 * milliseconds. A browser keeps it to tell whether the server's copy has changed since.
 */
export const Draft = Schema.Struct({
  problemId: Schema.String,
  marks: Marks,
  savedAt: Schema.Number,
});
export type Draft = typeof Draft.Type;

/** What the server answers to a save. */
export const DraftReceipt = Schema.Struct({ savedAt: Schema.Number });
export type DraftReceipt = typeof DraftReceipt.Type;

export const DraftRequest = Schema.Struct({ marks: Marks });
