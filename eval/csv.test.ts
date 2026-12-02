import { expect, test } from "bun:test";
import { parseCsv } from "./csv.ts";

test("splits rows and fields", () => {
  expect(parseCsv("a,b\n1,2\n")).toEqual([
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("keeps commas, quotes and line breaks that are inside a quoted field", () => {
  expect(parseCsv('name,note\nMaya,"said ""hi"", then\nleft"\r\n')).toEqual([
    ["name", "note"],
    ["Maya", 'said "hi", then\nleft'],
  ]);
});

test("reads a last row that has no line break after it", () => {
  expect(parseCsv("a,b\n1,")).toEqual([
    ["a", "b"],
    ["1", ""],
  ]);
});
