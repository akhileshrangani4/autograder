import { Schema } from "effect";

// A class list is a teacher's saved set of student names, such as "Period 3". Students pick
// their name from it, so no two names may match.

export const MAX_STUDENTS = 200;

const ListName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(60));
const StudentName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(60));

/** Two names that differ only in capital letters are the same student. */
export function nameKey(name: string): string {
  return name.toLowerCase();
}

const noRepeats = Schema.makeFilter<readonly string[]>(
  (names) => new Set(names.map(nameKey)).size === names.length,
  { description: "names that are all different, ignoring capital letters" },
);

const StudentNames = Schema.Array(StudentName).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(MAX_STUDENTS),
  noRepeats,
);

export const ClassListId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("ClassListId"));
export type ClassListId = typeof ClassListId.Type;

export const ClassList = Schema.Struct({
  id: ClassListId,
  name: ListName,
  names: Schema.Array(Schema.String),
});
export type ClassList = typeof ClassList.Type;

/** What a teacher sends to save a class list. */
export const ClassListDraft = Schema.Struct({ name: ListName, names: StudentNames });
export type ClassListDraft = typeof ClassListDraft.Type;
