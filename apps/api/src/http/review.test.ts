import { expect, test } from "bun:test";
import { SubmissionDetail, SubmissionReceipt } from "@autograder/shared";
import { Effect, Layer, Schema } from "effect";
import { CoreLayer } from "../routes.ts";
import { listen, newStudent, PNG, publishAssignment, startApi } from "../testing.ts";
import { Writer, WriterError } from "./writer.ts";

// These tests need the local Postgres: `bun run db:up`.

// A stand-in for the AI, which counts how often it is asked for a note.
let notesAsked = 0;
let noteFails = false;
const fake = Writer.layerFake(
  () => Effect.fail(new WriterError({ reason: "not used" })),
  () => {
    notesAsked++;
    if (noteFails) return Effect.fail(new WriterError({ reason: "test" }));
    return Effect.succeed("Subtracted 5 and stopped at 3x = 15.");
  },
);
const api = startApi(Layer.mergeAll(CoreLayer, fake));

/** A one-problem assignment worth 2 points. */
const draft = {
  title: "Linear equations",
  problems: [
    {
      prompt: "Solve for x: 3x + 5 = 20",
      answer: "x = 5",
      rubric: [{ description: "States x = 5", points: 2 }],
    },
  ],
};

/** The assignment, published, with Maya's work handed in. */
async function handedIn(work: unknown = { blank: false, png: PNG }) {
  const { token, id, joinCode } = await publishAssignment(api, draft);
  const { studentId, problemIds } = await newStudent(api, joinCode, "Maya");
  const problemId = problemIds[0] ?? "";
  const submit = async () =>
    Schema.decodeUnknownSync(SubmissionReceipt)(
      await api.json("POST", `/student/problems/${problemId}/submission`, studentId, work),
    );
  const { submissionId } = await submit();
  const path = `/assignments/${id}/submissions/${submissionId}`;
  return { token, id, studentId, problemId, submissionId, path, submit };
}

test("a teacher opens a submission and sees the student's whiteboard", async () => {
  const { token, path, problemId, submissionId } = await handedIn();
  const opened = Schema.decodeUnknownSync(SubmissionDetail)(await api.json("GET", path, token));
  expect(opened).toEqual({
    submissionId,
    studentName: "Maya",
    problemId,
    state: "queued",
    score: null,
    needsReview: false,
    overridden: false,
    criteria: null,
    png: PNG,
  });
});

test("a score the teacher sets by hand sticks, and the student sees it", async () => {
  const { token, path, studentId, problemId } = await handedIn();
  const scored = await api.json("POST", `${path}/score`, token, { score: 1 });
  expect(scored).toMatchObject({ state: "graded", score: 1, overridden: true });

  // Opening it again, as after a reload, shows the same score.
  expect(await api.json("GET", path, token)).toMatchObject({ score: 1, overridden: true });
  const scores = await listen(api, "/student/scores", studentId);
  expect(await scores.next()).toEqual({ problemId, state: "graded", score: 1 });
  await scores.close();
});

test("a score above what the problem is worth, or below zero, is refused", async () => {
  const { token, path } = await handedIn();
  expect((await api.call("POST", `${path}/score`, token, { score: 3 })).status).toBe(400);
  expect((await api.call("POST", `${path}/score`, token, { score: -1 })).status).toBe(400);
  expect((await api.call("POST", `${path}/score`, token, { score: 1.5 })).status).toBe(400);
});

test("after a reset the attempt is gone and the student can hand the problem in again", async () => {
  const { token, path, submissionId, submit } = await handedIn();
  expect((await api.call("POST", `${path}/reset`, token)).status).toBe(204);

  expect((await api.call("GET", path, token)).status).toBe(404);
  expect(await Bun.file(`.data/images/${submissionId}.png`).exists()).toBe(false);
  const again = await submit();
  expect(again.submissionId).not.toBe(submissionId);
  expect(again.state).toBe("queued");
});

test("a submission sent to be graded again goes back in line with its score cleared", async () => {
  const { token, path } = await handedIn();
  await api.json("POST", `${path}/score`, token, { score: 1 });
  const again = await api.json("POST", `${path}/regrade`, token);
  expect(again).toMatchObject({ state: "queued", score: null, overridden: false, png: PNG });
  expect(await api.json("GET", path, token)).toMatchObject({ state: "queued", score: null });
});

test("the note on a student's work is written once and then kept", async () => {
  const { token, path } = await handedIn();
  const before = notesAsked;
  const note = { note: "Subtracted 5 and stopped at 3x = 15." };
  expect(await api.json("POST", `${path}/note`, token)).toEqual(note);
  expect(await api.json("POST", `${path}/note`, token)).toEqual(note);
  expect(notesAsked).toBe(before + 1);
});

test("when the note cannot be written the teacher is told, and asking again tries again", async () => {
  const { token, path } = await handedIn();
  noteFails = true;
  expect((await api.call("POST", `${path}/note`, token)).status).toBe(502);
  noteFails = false;
  expect((await api.call("POST", `${path}/note`, token)).status).toBe(200);
});

test("a blank submission has nothing to write a note about", async () => {
  const { token, path } = await handedIn({ blank: true });
  expect((await api.call("POST", `${path}/note`, token)).status).toBe(409);
});

test("the report names the step the class missed, leaving out scores set by hand", async () => {
  const { token, id, problemId, path } = await handedIn({ blank: true });
  expect(await api.json("GET", `/assignments/${id}/insights`, token)).toMatchObject([
    { problemId, missed: 1, graded: 1 },
  ]);

  await api.json("POST", `${path}/score`, token, { score: 2 });
  expect(await api.json("GET", `/assignments/${id}/insights`, token)).toEqual([]);
  const other = await handedIn();
  expect((await api.call("GET", `/assignments/${id}/insights`, other.token)).status).toBe(404);
});

test("a teacher cannot open, score, regrade or reset another teacher's submission", async () => {
  const mine = await handedIn();
  const theirs = await handedIn();
  expect((await api.call("GET", theirs.path, mine.token)).status).toBe(404);
  expect((await api.call("POST", `${theirs.path}/score`, mine.token, { score: 1 })).status).toBe(
    404,
  );
  expect((await api.call("POST", `${theirs.path}/reset`, mine.token)).status).toBe(404);
  expect((await api.call("POST", `${theirs.path}/regrade`, mine.token)).status).toBe(404);
  expect((await api.call("POST", `${theirs.path}/note`, mine.token)).status).toBe(404);
  expect((await api.call("GET", theirs.path)).status).toBe(401);
});
