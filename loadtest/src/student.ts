import {
  JoinedStudent,
  StudentAssignment,
  StudentScore,
  SubmissionReceipt,
} from "@autograder/shared";
import { Schema } from "effect";
import { follow, send, sendWithRetry } from "./http.ts";
import type { StudentPlan } from "./plan.ts";
import type { Outcome } from "./summary.ts";

const joined = Schema.decodeUnknownOption(JoinedStudent);
const assignment = Schema.decodeUnknownOption(StudentAssignment);
const score = Schema.decodeUnknownOption(StudentScore);
const receipt = Schema.decodeUnknownOption(SubmissionReceipt);

export type Classroom = {
  readonly base: string;
  readonly joinCode: string;
  /** The whiteboard every student hands in, as a base64 PNG. */
  readonly png: string;
  /** How often a student's unfinished whiteboard is saved while they work. 0 turns it off. */
  readonly draftEveryMs: number;
  /** Milliseconds since the run began. */
  readonly now: () => number;
  /** How long to wait, after the last problem, for scores that have not shown yet. */
  readonly graceMs: number;
};

// A whiteboard part way through: a few strokes, as the web app saves while a student draws.
const DRAFT = {
  marks: Array.from({ length: 8 }, (_, stroke) => ({
    kind: "pen",
    points: Array.from({ length: 40 }, (_, point) => ({ x: point * 12, y: stroke * 40 + point })),
  })),
};

async function sleepUntil(room: Classroom, atMs: number) {
  const wait = atMs - room.now();
  if (wait > 0) await Bun.sleep(wait);
}

/**
 * One student, from joining to the last score. They never wait for a score before starting
 * the next problem, as in the web app. Returns one outcome per problem in the plan.
 */
export async function runStudent(room: Classroom, plan: StudentPlan): Promise<Outcome[]> {
  const base = { classIndex: plan.classIndex, student: plan.name };
  const never = (problem: number, attempts: number): Outcome => ({
    ...base,
    problem,
    sentAtMs: plan.submitAtMs[problem] ?? 0,
    ackMs: null,
    scoreMs: null,
    state: "none",
    attempts,
    submissionId: null,
  });

  await sleepUntil(room, plan.joinAtMs);
  const join = await sendWithRetry(() =>
    send(room.base, "POST", `/join/${room.joinCode}`, {}, { name: plan.name, resume: false }),
  );
  const me = joined(join.reply.body);
  if (join.reply.status !== 200 || me._tag === "None") {
    return plan.submitAtMs.map((_, problem) => never(problem, 1));
  }
  const caller = { token: me.value.studentId };
  const read = await sendWithRetry(() => send(room.base, "GET", "/student/assignment", caller));
  const work = assignment(read.reply.body);
  if (work._tag === "None") return plan.submitAtMs.map((_, problem) => never(problem, 1));
  const problemIds = work.value.problems.map((problem) => problem.id);

  // The held-open connection. Each finished score is noted with the moment it showed.
  const shown = new Map<string, { atMs: number; state: "graded" | "failed" }>();
  const closing = new AbortController();
  const listening = (async () => {
    while (!closing.signal.aborted) {
      await follow(room.base, "/student/scores", caller, closing.signal, (event) => {
        const update = score(event);
        if (update._tag === "None") return;
        const { problemId, state } = update.value;
        if (state !== "graded" && state !== "failed") return;
        if (!shown.has(problemId)) shown.set(problemId, { atMs: room.now(), state });
      });
      if (!closing.signal.aborted) await Bun.sleep(1000);
    }
  })();

  const sent: {
    problem: number;
    sentAtMs: number;
    ackMs: number | null;
    attempts: number;
    id: string | null;
  }[] = [];
  for (const [problem, submitAtMs] of plan.submitAtMs.entries()) {
    const problemId = problemIds[problem];
    if (problemId === undefined) break;
    // As the web app does: the first stroke is saved at once, then the whiteboard at intervals,
    // one save at a time.
    const saveDraft = () =>
      send(room.base, "PUT", `/student/problems/${problemId}/draft`, caller, DRAFT);
    if (room.draftEveryMs > 0) await saveDraft();
    while (room.draftEveryMs > 0 && submitAtMs - room.now() > room.draftEveryMs) {
      await Bun.sleep(room.draftEveryMs);
      await saveDraft();
    }
    await sleepUntil(room, submitAtMs);
    const sentAtMs = room.now();
    const submit = await sendWithRetry(() =>
      send(room.base, "POST", `/student/problems/${problemId}/submission`, caller, {
        blank: false,
        png: room.png,
      }),
    );
    const saved = receipt(submit.reply.body);
    let ackMs: number | null = null;
    let id: string | null = null;
    if (submit.reply.status === 200 && saved._tag === "Some") {
      ackMs = room.now() - sentAtMs;
      id = saved.value.submissionId;
    }
    sent.push({ problem, sentAtMs, ackMs, attempts: submit.attempts, id });
  }

  // Wait for the scores still on their way, up to the grace time.
  const deadline = room.now() + room.graceMs;
  const waitingFor = sent
    .filter((item) => item.id !== null)
    .map((item) => problemIds[item.problem]);
  while (room.now() < deadline && waitingFor.some((id) => id !== undefined && !shown.has(id))) {
    await Bun.sleep(100);
  }
  closing.abort();
  await listening;

  return plan.submitAtMs.map((_, problem): Outcome => {
    const item = sent[problem];
    if (item === undefined) return never(problem, 0);
    const arrival = shown.get(problemIds[problem] ?? "");
    let scoreMs: number | null = null;
    let state: Outcome["state"] = "none";
    if (arrival !== undefined && item.id !== null) {
      scoreMs = arrival.atMs - item.sentAtMs;
      state = arrival.state;
    }
    return {
      ...base,
      problem,
      sentAtMs: item.sentAtMs,
      ackMs: item.ackMs,
      scoreMs,
      state,
      attempts: item.attempts,
      submissionId: item.id,
    };
  });
}
