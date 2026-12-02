import { type AssignmentDraft, MAX_POINTS, MAX_PROBLEMS } from "@autograder/shared";

// The assignment as the editor holds it. Pure: every function returns a new value.

export type CriterionRow = {
  readonly key: string;
  readonly description: string;
  readonly points: number;
};
export type ProblemCard = {
  readonly key: string;
  readonly prompt: string;
  readonly answer: string;
  readonly rubric: readonly CriterionRow[];
};
export type EditorDraft = { readonly title: string; readonly problems: readonly ProblemCard[] };

// Rows need a key that stays put while the teacher types. It never leaves the browser.
const newKey = () => crypto.randomUUID();

export function emptyCriterion(): CriterionRow {
  return { key: newKey(), description: "", points: 1 };
}

export function emptyProblem(): ProblemCard {
  return { key: newKey(), prompt: "", answer: "", rubric: [emptyCriterion()] };
}

export function emptyDraft(): EditorDraft {
  return { title: "", problems: [emptyProblem()] };
}

export function fromDraft(draft: AssignmentDraft): EditorDraft {
  return {
    title: draft.title,
    problems: draft.problems.map((problem) => ({
      key: newKey(),
      prompt: problem.prompt,
      answer: problem.answer,
      rubric: problem.rubric.map((criterion) => ({ key: newKey(), ...criterion })),
    })),
  };
}

export function toDraft(editor: EditorDraft): AssignmentDraft {
  return {
    title: editor.title.trim(),
    problems: editor.problems.map((problem) => ({
      prompt: problem.prompt.trim(),
      answer: problem.answer.trim(),
      rubric: problem.rubric.map((criterion) => ({
        description: criterion.description.trim(),
        points: criterion.points,
      })),
    })),
  };
}

/** Points as typed, kept to a whole number the rubric allows. */
export function clampPoints(typed: number): number {
  if (!Number.isFinite(typed)) return 1;
  return Math.min(MAX_POINTS, Math.max(1, Math.round(typed)));
}

export function totalPoints(problem: ProblemCard): number {
  return problem.rubric.reduce((sum, criterion) => sum + criterion.points, 0);
}

function isBlank(problem: ProblemCard): boolean {
  const typed = [problem.prompt, problem.answer, ...problem.rubric.map((row) => row.description)];
  return typed.every((text) => text.trim() === "");
}

/** True while the teacher has typed nothing, so AI writing can fill the page without loss. */
export function isUntouched(editor: EditorDraft): boolean {
  return editor.title.trim() === "" && editor.problems.every(isBlank);
}

/**
 * Brings what the AI wrote into the editor. Problems the teacher already typed are kept and
 * the new ones go after them, up to the most an assignment can hold.
 */
export function withWritten(editor: EditorDraft, written: AssignmentDraft): EditorDraft {
  const incoming = fromDraft(written);
  if (isUntouched(editor)) return incoming;
  const kept = editor.problems.filter((problem) => !isBlank(problem));
  let title = editor.title;
  if (title.trim() === "") title = incoming.title;
  return { title, problems: [...kept, ...incoming.problems].slice(0, MAX_PROBLEMS) };
}

/** What still has to be filled in before saving, in plain words. Empty when ready. */
export function missing(editor: EditorDraft): readonly string[] {
  const gaps: string[] = [];
  if (editor.title.trim() === "") gaps.push("Give the assignment a title.");
  for (const [index, problem] of editor.problems.entries()) {
    const name = `Problem ${index + 1}`;
    if (problem.prompt.trim() === "") gaps.push(`${name} needs the problem itself.`);
    if (problem.answer.trim() === "") gaps.push(`${name} needs a correct answer.`);
    if (problem.rubric.some((criterion) => criterion.description.trim() === "")) {
      gaps.push(`${name} has a rubric line with nothing written in it.`);
    }
  }
  return gaps;
}
