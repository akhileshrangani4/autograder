import { randomInt } from "node:crypto";

/** A random 6-digit join code, such as "041977". */
export function newJoinCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}
