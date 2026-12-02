import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Assignment, GradeUpdate } from "@autograder/shared";
import { Schema } from "effect";
import { type Caller, follow, send } from "./http.ts";
import { burstPlan, dayPlan, peakPerSecond, type StudentPlan, seeded } from "./plan.ts";
import { type Classroom, runStudent } from "./student.ts";
import { type Audit, type Outcome, render, type Sample, summarize } from "./summary.ts";

// Runs a load test against a deployed API. See loadtest/README.md.

const { values: flags } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    shape: { type: "string", default: "day" },
    classes: { type: "string", default: "34" },
    "class-size": { type: "string", default: "30" },
    problems: { type: "string", default: "8" },
    "start-window": { type: "string", default: "300" },
    "think-min": { type: "string", default: "20" },
    "think-max": { type: "string", default: "90" },
    "burst-window": { type: "string", default: "10" },
    "draft-every": { type: "string", default: "10" },
    grace: { type: "string", default: "120" },
    seed: { type: "string", default: "1" },
    image: { type: "string" },
    "real-model": { type: "boolean", default: false },
    label: { type: "string", default: "" },
  },
});

const say = (text: string) => process.stdout.write(`${text}\n`);
function stop(reason: string): never {
  console.error(reason);
  process.exit(1);
}
const seconds = (name: keyof typeof flags) => Number(flags[name]) * 1000;

const base = flags.url.replace(/\/$/, "");
const loadTestKey = process.env["LOAD_TEST_KEY"];
if (loadTestKey === undefined) stop("Set LOAD_TEST_KEY to the key the API was started with.");
if (flags.shape !== "day" && flags.shape !== "burst") stop("--shape is day or burst.");

const classes = Number(flags.classes);
const classSize = Number(flags["class-size"]);
const roll = seeded(Number(flags.seed));
let problems = Number(flags.problems);
let plan: StudentPlan[];
if (flags.shape === "burst") {
  problems = 1;
  const shape = {
    classes,
    classSize,
    joinWindowMs: 20_000,
    burstWindowMs: seconds("burst-window"),
  };
  plan = burstPlan(shape, roll);
} else {
  plan = dayPlan(
    {
      classes,
      classSize,
      problems,
      startWindowMs: seconds("start-window"),
      arriveOverMs: 30_000,
      thinkMinMs: seconds("think-min"),
      thinkMaxMs: seconds("think-max"),
    },
    roll,
  );
}

// The whiteboard each student hands in. Without --image it is the size of a real one (about
// 25 KB) but not a picture, which is all the simulated model needs.
let image = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  crypto.getRandomValues(new Uint8Array(25_000)),
]);
if (flags.image !== undefined) image = Buffer.from(await Bun.file(flags.image).arrayBuffer());
if (flags["real-model"] && flags.image === undefined) {
  stop("--real-model needs --image, a real whiteboard PNG for the model to read.");
}

// With --real-model the teachers are ordinary ones, so the real model grades the work.
let asTeacher: Caller = { loadTestKey };
if (flags["real-model"]) asTeacher = {};

const decodeAssignment = Schema.decodeUnknownOption(Assignment);
const decodeToken = Schema.decodeUnknownOption(Schema.Struct({ token: Schema.String }));
const decodeUpdate = Schema.decodeUnknownOption(GradeUpdate);
const decodeStats = Schema.decodeUnknownOption(
  Schema.Struct({ queued: Schema.Number, grading: Schema.Number }),
);

type Class = { readonly token: string; readonly id: string; readonly joinCode: string };

/** A teacher writes and publishes one assignment. */
async function openClass(index: number): Promise<Class> {
  const created = await send(base, "POST", "/teachers", asTeacher);
  const teacher = decodeToken(created.body);
  if (teacher._tag === "None") stop(`Could not create a teacher (HTTP ${created.status}).`);
  const caller = { token: teacher.value.token };
  const draft = {
    title: `Load test class ${index + 1}`,
    problems: Array.from({ length: problems }, (_, problem) => ({
      prompt: `Solve for x: ${problem + 2}x + 5 = ${problem + 2} * 4 + 5`,
      answer: "x = 4",
      rubric: [
        { description: "Subtracts 5 from both sides", points: 1 },
        { description: "Divides both sides by the coefficient", points: 1 },
        { description: "States x = 4", points: 1 },
      ],
    })),
  };
  const saved = decodeAssignment((await send(base, "POST", "/assignments", caller, draft)).body);
  if (saved._tag === "None") stop("Could not save an assignment.");
  const path = `/assignments/${saved.value.id}/publish`;
  const published = decodeAssignment(
    (await send(base, "POST", path, caller, { joinMode: "open" })).body,
  );
  if (published._tag === "None" || published.value.joinCode === null) {
    stop("Could not publish an assignment.");
  }
  return { token: teacher.value.token, id: saved.value.id, joinCode: published.value.joinCode };
}

/**
 * Reads how the server says every submission of a class ended, from the teacher's report.
 * A busy server can be slow to answer, so it tries a few times.
 */
async function auditClass(room: Class, expected: number, into: Map<string, string>) {
  const seen = new Set<string>();
  for (let tries = 0; tries < 3 && seen.size < expected; tries++) {
    const closing = new AbortController();
    const limit = setTimeout(() => closing.abort(), 30_000);
    const path = `/assignments/${room.id}/grades`;
    await follow(base, path, { token: room.token }, closing.signal, (event) => {
      const update = decodeUpdate(event);
      if (update._tag === "None") return;
      into.set(update.value.submissionId, update.value.state);
      seen.add(update.value.submissionId);
      if (seen.size >= expected) closing.abort();
    });
    clearTimeout(limit);
  }
}

const total = plan.reduce((sum, student) => sum + student.submitAtMs.length, 0);
const lastSubmitMs = Math.max(...plan.map((student) => student.submitAtMs.at(-1) ?? 0));
say(
  `${flags.shape}: ${classes} classes of ${classSize}, ${problems} problems each, against ${base}`,
);
say(
  `${total} submissions over ${Math.round(lastSubmitMs / 1000)} s, at most ${peakPerSecond(plan)} in one second`,
);

const rooms: Class[] = [];
for (let index = 0; index < classes; index++) rooms.push(await openClass(index));
say(`${rooms.length} classes are open. Starting.`);

const startedAt = performance.now();
const now = () => performance.now() - startedAt;

// The waiting work, read once a second for the whole run.
const samples: Sample[] = [];
let sampling = true;
const sampler = (async () => {
  while (sampling) {
    const stats = decodeStats((await send(base, "GET", "/load-test/stats", { loadTestKey })).body);
    if (stats._tag === "Some") samples.push({ atMs: Math.round(now()), ...stats.value });
    await Bun.sleep(1000);
  }
})();

const progress = setInterval(() => {
  const latest = samples.at(-1);
  say(
    `  ${Math.round(now() / 1000)} s: ${latest?.queued ?? "?"} queued, ${latest?.grading ?? "?"} being graded`,
  );
}, 10_000);

const png = image.toString("base64");
const outcomes: Outcome[] = (
  await Promise.all(
    plan.map((student) => {
      const room = rooms[student.classIndex];
      if (room === undefined) return [];
      const classroom: Classroom = {
        base,
        joinCode: room.joinCode,
        png,
        draftEveryMs: seconds("draft-every"),
        now,
        graceMs: seconds("grace"),
      };
      return runStudent(classroom, student);
    }),
  )
).flat();

clearInterval(progress);
sampling = false;
await sampler;

const audit = new Map<string, string>();
await Promise.all(
  rooms.map((room, index) => {
    const expected = outcomes.filter((o) => o.classIndex === index && o.submissionId !== null);
    return auditClass(room, expected.length, audit);
  }),
);
const checked: Audit = audit;

const summary = summarize(outcomes, samples, checked);
say("");
say(render(summary));

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
let name = `${flags.shape}-${stamp}`;
if (flags.label !== "") name = `${flags.label}-${stamp}`;
const folder = join(import.meta.dir, "..", "results");
await mkdir(folder, { recursive: true });
const file = join(folder, `${name}.json`);
const settings = { ...flags, url: base, classes, classSize, problems, submissions: total };
await Bun.write(file, JSON.stringify({ settings, summary, samples, outcomes }, null, 1));
say(`\nSaved to ${file}`);
if (summary.lost > 0) process.exit(2);
