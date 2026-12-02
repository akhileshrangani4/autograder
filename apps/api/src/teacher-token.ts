import { createHash, randomBytes } from "node:crypto";

/** A new secret for a teacher's link: 32 random bytes, safe to put in a URL. */
export function newTeacherToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What is stored in place of the token. */
export function hashTeacherToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
