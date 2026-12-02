import { join } from "node:path";
import { parseCsv } from "./csv.ts";

// Builds the fixed test set for the model test from DrawEduMath: real students' handwritten
// math answers, with questions about each image that teachers answered yes or no.
// Run with `bun run eval:pick`. The output is committed, so this only runs to change the set.
//
// DrawEduMath is by Baral et al. (NAACL 2025), licensed CC BY-NC 4.0:
// https://huggingface.co/datasets/allenai/DrawEduMath

const SOURCE_URL =
  "https://huggingface.co/datasets/allenai/DrawEduMath/resolve/main/Data/DrawEduMath_QA.csv";
const OUTPUT_PATH = join(import.meta.dir, "samples.json");
const IMAGE_COUNT = 30;
const QUESTIONS_PER_IMAGE = 2;

export type SampleQuestion = {
  readonly id: string;
  readonly text: string;
  /** The teacher's answer: true for yes, false for no. */
  readonly expected: boolean;
};

export type Sample = {
  readonly image: string;
  readonly url: string;
  readonly sha256: string;
  readonly problemId: string;
  readonly questions: readonly SampleQuestion[];
};

type YesNo = { readonly text: string; readonly expected: boolean };

/** Keeps only the questions a teacher answered with a plain yes or no. */
export function yesNoQuestions(teacherQa: string): YesNo[] {
  const pairs: unknown = JSON.parse(teacherQa);
  if (!Array.isArray(pairs)) return [];
  const kept: YesNo[] = [];
  for (const pair of pairs) {
    if (typeof pair?.question !== "string" || typeof pair?.answer !== "string") continue;
    // "What errors...?" answered "No errors" is not a yes/no question, so check how it opens.
    if (!/^(did|does|do|is|are|was|were|has|have|can)\b/i.test(pair.question.trim())) continue;
    const answer = pair.answer.trim().toLowerCase();
    const yes = /^yes\b/.test(answer);
    const no = /^no\b/.test(answer);
    if (yes || no) kept.push({ text: pair.question.trim(), expected: yes });
  }
  return kept;
}

/**
 * Picks images in a fixed order (by image hash), one per problem, taking the questions whose
 * answer is rarer so far and passing over images that would make the imbalance worse. That
 * keeps yes and no close to even, so a model cannot score well by always saying yes.
 */
export function pickSamples(rows: readonly Record<string, string>[]): Sample[] {
  const ordered = [...rows].sort((a, b) =>
    (a["Image SHA256"] ?? "").localeCompare(b["Image SHA256"] ?? ""),
  );
  const usedProblems = new Set<string>();
  const samples: Sample[] = [];
  let yesCount = 0;
  let noCount = 0;

  for (const row of ordered) {
    if (samples.length === IMAGE_COUNT) break;
    const problemId = row["Problem ID"] ?? "";
    if (usedProblems.has(problemId)) continue;
    const candidates = yesNoQuestions(row["QA Teacher"] ?? "[]");
    if (candidates.length < QUESTIONS_PER_IMAGE) continue;

    const wantYes = yesCount <= noCount;
    const lopsided = Math.abs(yesCount - noCount) >= QUESTIONS_PER_IMAGE;
    if (lopsided && !candidates.some((question) => question.expected === wantYes)) continue;
    const rarerFirst = [
      ...candidates.filter((question) => question.expected === wantYes),
      ...candidates.filter((question) => question.expected !== wantYes),
    ];
    const image = row["Image Name"] ?? "";
    const questions = rarerFirst.slice(0, QUESTIONS_PER_IMAGE).map((question, index) => ({
      id: `${image.slice(0, 8)}-${index + 1}`,
      text: question.text,
      expected: question.expected,
    }));
    for (const question of questions) {
      if (question.expected) yesCount++;
      else noCount++;
    }
    usedProblems.add(problemId);
    samples.push({
      image,
      url: row["Image URL"] ?? "",
      sha256: row["Image SHA256"] ?? "",
      problemId,
      questions,
    });
  }
  return samples;
}

function toRecords(table: readonly string[][]): Record<string, string>[] {
  const [header, ...body] = table;
  if (header === undefined) return [];
  return body.map((fields) =>
    Object.fromEntries(header.map((name, index) => [name, fields[index] ?? ""])),
  );
}

if (import.meta.main) {
  const response = await fetch(SOURCE_URL);
  if (!response.ok) {
    console.error(`Could not download DrawEduMath: HTTP ${response.status}`);
    process.exit(1);
  }
  const samples = pickSamples(toRecords(parseCsv(await response.text())));
  await Bun.write(OUTPUT_PATH, `${JSON.stringify(samples, null, 2)}\n`);
  const questions = samples.flatMap((sample) => sample.questions);
  const yes = questions.filter((question) => question.expected).length;
  process.stdout.write(
    `Wrote ${samples.length} images and ${questions.length} questions (${yes} yes, ${questions.length - yes} no).\n`,
  );
}
