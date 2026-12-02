import { Option, Schema } from "effect";
import { Kept } from "./kept-boards.ts";

// Reads and writes the whiteboards this browser keeps. A browser can refuse storage, in a
// private window or when it is full, and then the server's copy is the only one.

const decode = Schema.decodeUnknownOption(Kept);

function prefix(studentId: string): string {
  return `board:${studentId}:`;
}

export function keep(studentId: string, problemId: string, board: Kept): void {
  try {
    localStorage.setItem(prefix(studentId) + problemId, JSON.stringify(board));
  } catch {
    // Nothing to do: the server's copy still gets this work.
  }
}

export function forget(studentId: string, problemId: string): void {
  try {
    localStorage.removeItem(prefix(studentId) + problemId);
  } catch {
    // A copy that stays is checked against the server's when the page opens.
  }
}

export function readKept(studentId: string): Map<string, Kept> {
  const kept = new Map<string, Kept>();
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key === null || !key.startsWith(prefix(studentId))) continue;
      const board = decode(JSON.parse(localStorage.getItem(key) ?? "null"));
      if (Option.isSome(board)) kept.set(key.slice(prefix(studentId).length), board.value);
    }
  } catch {
    return kept;
  }
  return kept;
}
