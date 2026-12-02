import { expect, test } from "bun:test";
import { parseNames } from "./class-names.ts";

test("pasted names are read one per line, without blanks or repeats", () => {
  expect(parseNames("Maya\n  Leo  \n\nmaya\nSam\n")).toEqual(["Maya", "Leo", "Sam"]);
  expect(parseNames("  \n")).toEqual([]);
});
