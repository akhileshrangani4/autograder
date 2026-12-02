import { expect, test } from "bun:test";
import {
  Assignment,
  JoinedStudent,
  MAX_IMAGE_BYTES,
  Roster,
  SubmissionReceipt,
} from "@autograder/shared";
import { Schema } from "effect";
import { listen, newStudent, newTeacher, PNG, startApi } from "../testing.ts";

// These tests need the local Postgres: `bun run db:up`.

const api = startApi();

async function publishedCode(names?: readonly string[]): Promise<string> {
  return (await published(names)).code;
}

/** Publishes a one-problem assignment. */
async function published(
  names?: readonly string[],
): Promise<{ code: string; token: string; id: string }> {
  const token = await newTeacher(api);
  const saved = await api.call("POST", "/assignments", token, {
    title: "Linear equations",
    problems: [
      {
        prompt: "Solve for x: 3x + 5 = 20",
        answer: "x = 5",
        rubric: [{ description: "States x = 5", points: 1 }],
      },
    ],
  });
  const { id } = Schema.decodeUnknownSync(Assignment)(await saved.json());

  let publish: unknown = { joinMode: "open" };
  if (names !== undefined) {
    const list = await api.call("POST", "/class-lists", token, { name: "Period 3", names });
    const { id: classListId } = Schema.decodeUnknownSync(Schema.Struct({ id: Schema.String }))(
      await list.json(),
    );
    publish = { joinMode: "list", classListId };
  }
  const published = await api.call("POST", `/assignments/${id}/publish`, token, publish);
  const { joinCode } = Schema.decodeUnknownSync(Assignment)(await published.json());
  if (joinCode === null) throw new Error("publish returned no join code");
  return { code: joinCode, token, id };
}

async function join(code: string, name: string, resume = false): Promise<Response> {
  return api.call("POST", `/join/${code}`, undefined, { name, resume });
}

async function joined(response: Response): Promise<JoinedStudent> {
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(JoinedStudent)(await response.json());
}

test("with a class list, the join screen shows the names in alphabetical order and who has joined", async () => {
  const code = await publishedCode(["Maya", "Leo"]);
  await joined(await join(code, "Maya"));

  const info = await api.call("GET", `/join/${code}`);
  expect(await info.json()).toEqual({
    title: "Linear equations",
    joinMode: "list",
    names: [
      { name: "Leo", joined: false },
      { name: "Maya", joined: true },
    ],
  });
});

test("with a class list, a name that is not on it cannot join", async () => {
  const code = await publishedCode(["Maya"]);
  expect((await join(code, "Zed")).status).toBe(403);
});

test("in open mode, a student joins by typing a name and no names are listed", async () => {
  const code = await publishedCode();
  const student = await joined(await join(code, "  Aiko "));
  expect(student.name).toBe("Aiko");

  const info = await api.call("GET", `/join/${code}`);
  expect(await info.json()).toEqual({ title: "Linear equations", joinMode: "open", names: [] });
});

test("a name already in use must be confirmed, and then resumes as the same student", async () => {
  const code = await publishedCode();
  const first = await joined(await join(code, "Maya"));

  expect((await join(code, "maya")).status).toBe(409);
  const resumed = await joined(await join(code, "maya", true));
  expect(resumed).toEqual(first);
});

test("a joined student sees the prompts but never the answer or the rubric", async () => {
  const code = await publishedCode();
  const student = await joined(await join(code, "Maya"));

  const response = await api.call("GET", "/student/assignment", student.studentId);
  const text = await response.text();
  expect(JSON.parse(text)).toMatchObject({
    title: "Linear equations",
    studentName: "Maya",
    problems: [{ prompt: "Solve for x: 3x + 5 = 20", points: 1 }],
  });
  expect(text).not.toContain("x = 5");
  expect(text).not.toContain("rubric");
});

test("an unknown code, or a made-up student id, is refused", async () => {
  expect((await api.call("GET", "/join/000000")).status).toBe(404);
  expect((await join("000000", "Maya")).status).toBe(404);
  expect((await api.call("GET", "/student/assignment")).status).toBe(401);
  expect((await api.call("GET", "/student/assignment", crypto.randomUUID())).status).toBe(401);
  expect((await api.call("GET", "/student/assignment", "not-an-id")).status).toBe(401);
});

/** Joins a fresh assignment as Maya and returns what is needed to submit. */
async function readyToSubmit(): Promise<{
  studentId: string;
  problemId: string;
  token: string;
  id: string;
}> {
  const { code, token, id } = await published();
  const { studentId, problemIds } = await newStudent(api, code, "Maya");
  return { studentId, problemId: problemIds[0] ?? "", token, id };
}

async function submit(studentId: string, problemId: string, body: unknown): Promise<Response> {
  return api.call("POST", `/student/problems/${problemId}/submission`, studentId, body);
}

async function receipt(response: Response): Promise<SubmissionReceipt> {
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(SubmissionReceipt)(await response.json());
}

test("a submission is saved with its image and waits to be graded", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const saved = await receipt(await submit(studentId, problemId, { blank: false, png: PNG }));

  expect(saved.state).toBe("queued");
  const image = Bun.file(`.data/images/${saved.submissionId}.png`);
  expect(await image.exists()).toBe(true);
});

test("sending the same problem again changes nothing and returns the first receipt", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const first = await receipt(await submit(studentId, problemId, { blank: false, png: PNG }));
  const again = await receipt(await submit(studentId, problemId, { blank: true }));
  expect(again).toEqual(first);
});

test("two submits at the same moment still make one submission", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const body = { blank: false, png: PNG };
  const both = await Promise.all([
    submit(studentId, problemId, body),
    submit(studentId, problemId, body),
  ]);
  const [a, b] = [await receipt(both[0]), await receipt(both[1])];
  expect(a).toEqual(b);
});

test("a blank submission is graded at once and stores no image", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const saved = await receipt(await submit(studentId, problemId, { blank: true }));
  expect(saved.state).toBe("graded");
  expect(await Bun.file(`.data/images/${saved.submissionId}.png`).exists()).toBe(false);
});

test("a file that is not a PNG, or is too large, is refused", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const notPng = Buffer.from("hello").toString("base64");
  const tooLarge = "A".repeat(MAX_IMAGE_BYTES * 2);
  expect((await submit(studentId, problemId, { blank: false, png: notPng })).status).toBe(400);
  expect((await submit(studentId, problemId, { blank: false, png: tooLarge })).status).toBe(400);
});

test("a student cannot submit to a problem from another assignment", async () => {
  const mine = await readyToSubmit();
  const theirs = await readyToSubmit();
  const response = await submit(mine.studentId, theirs.problemId, { blank: true });
  expect(response.status).toBe(404);
});

test("once a student has submitted, the teacher can no longer change the problems", async () => {
  const { studentId, problemId, token, id } = await readyToSubmit();
  await receipt(await submit(studentId, problemId, { blank: true }));

  const replaced = await api.call("PUT", `/assignments/${id}`, token, {
    title: "Changed",
    problems: [{ prompt: "1 + 1", answer: "2", rubric: [{ description: "Says 2", points: 1 }] }],
  });
  expect(replaced.status).toBe(409);
});

const BOARD = [
  {
    kind: "pen",
    points: [
      { x: 10, y: 10 },
      { x: 40.5, y: 22 },
    ],
  },
  { kind: "text", at: { x: 80, y: 70 }, text: "x = 5" },
];

async function saveDraft(studentId: string, problemId: string, marks: unknown): Promise<Response> {
  return api.call("PUT", `/student/problems/${problemId}/draft`, studentId, { marks });
}

test("a whiteboard saved while working is there when the student comes back", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const saved = await saveDraft(studentId, problemId, BOARD);
  expect(saved.status).toBe(200);
  const { savedAt } = (await saved.json()) as { savedAt: number };

  // Any device that knows the student shows the same work, with the time it was saved.
  const found = await api.call("GET", "/student/drafts", studentId);
  expect(await found.json()).toEqual([{ problemId, marks: BOARD, savedAt }]);
});

test("saving a whiteboard again replaces the one before, with a later time", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const first = (await (await saveDraft(studentId, problemId, BOARD)).json()) as {
    savedAt: number;
  };
  await Bun.sleep(5);
  const second = (await (await saveDraft(studentId, problemId, [])).json()) as {
    savedAt: number;
  };
  const found = await api.call("GET", "/student/drafts", studentId);
  expect(await found.json()).toEqual([{ problemId, marks: [], savedAt: second.savedAt }]);
  expect(second.savedAt).toBeGreaterThan(first.savedAt);
});

test("a student's saved whiteboard is theirs alone", async () => {
  const mine = await readyToSubmit();
  const theirs = await readyToSubmit();
  await saveDraft(mine.studentId, mine.problemId, BOARD);

  expect(await (await api.call("GET", "/student/drafts", theirs.studentId)).json()).toEqual([]);
  expect((await saveDraft(mine.studentId, theirs.problemId, BOARD)).status).toBe(404);
  expect((await api.call("GET", "/student/drafts")).status).toBe(401);
});

test("after the teacher replaces the problems, the old whiteboard is refused and the new one saves", async () => {
  const { studentId, problemId, token, id } = await readyToSubmit();
  expect((await saveDraft(studentId, problemId, BOARD)).status).toBe(200);

  const replaced = await api.call("PUT", `/assignments/${id}`, token, {
    title: "Changed",
    problems: [{ prompt: "1 + 1", answer: "2", rubric: [{ description: "Says 2", points: 1 }] }],
  });
  expect(replaced.status).toBe(200);
  const now = (await (await api.call("GET", "/student/assignment", studentId)).json()) as {
    problems: { id: string }[];
  };

  expect((await saveDraft(studentId, problemId, BOARD)).status).toBe(404);
  expect((await saveDraft(studentId, now.problems[0]?.id ?? "", BOARD)).status).toBe(200);
});

test("a whiteboard that is not a whiteboard, or is far too large, is refused", async () => {
  const { studentId, problemId } = await readyToSubmit();
  const huge = [{ kind: "pen", points: Array.from({ length: 20_001 }, () => ({ x: 1, y: 1 })) }];
  expect((await saveDraft(studentId, problemId, [{ kind: "spray" }])).status).toBe(400);
  expect((await saveDraft(studentId, problemId, huge)).status).toBe(400);
});

async function roster(response: Response): Promise<Roster> {
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(Roster)(await response.json());
}

test("a student whose name is missing asks to be added, and joins once the teacher adds them", async () => {
  const { code, token, id } = await published(["Maya"]);
  const asked = await api.call("POST", `/join/${code}/add-me`, undefined, { name: "Leo" });
  expect(asked.status).toBe(204);

  // Until the teacher says yes, Leo is not on the join screen and cannot join.
  const info = await api.call("GET", `/join/${code}`);
  expect(await info.json()).toMatchObject({ names: [{ name: "Maya", joined: false }] });
  expect((await join(code, "Leo")).status).toBe(403);

  const before = await roster(await api.call("GET", `/assignments/${id}/students`, token));
  expect(before.map((row) => [row.name, row.status])).toEqual([
    ["Leo", "waiting"],
    ["Maya", "listed"],
  ]);
  const leo = before[0]?.id ?? "";

  const after = await roster(
    await api.call("POST", `/assignments/${id}/students/${leo}/add`, token),
  );
  expect(after.map((row) => [row.name, row.status])).toEqual([
    ["Leo", "listed"],
    ["Maya", "listed"],
  ]);
  await joined(await join(code, "Leo"));
});

test("the teacher's held-open roster shows a request to be added, and a join, as each happens", async () => {
  const { code, token, id } = await published(["Maya"]);
  const live = await listen(api, `/assignments/${id}/students/live`, token);
  const next = async () =>
    Schema.decodeUnknownSync(Roster)(await live.next()).map((row) => [row.name, row.status]);
  expect(await next()).toEqual([["Maya", "listed"]]);

  await api.call("POST", `/join/${code}/add-me`, undefined, { name: "Leo" });
  expect(await next()).toEqual([
    ["Leo", "waiting"],
    ["Maya", "listed"],
  ]);

  await joined(await join(code, "Maya"));
  expect(await next()).toEqual([
    ["Leo", "waiting"],
    ["Maya", "joined"],
  ]);
  await live.close();

  const other = await newTeacher(api);
  const denied = await api.call("GET", `/assignments/${id}/students/live`, other);
  expect(denied.status).toBe(404);
});

test("asking twice, or asking for a name already on the list, adds nobody", async () => {
  const { code, token, id } = await published(["Maya"]);
  await api.call("POST", `/join/${code}/add-me`, undefined, { name: "Leo" });
  await api.call("POST", `/join/${code}/add-me`, undefined, { name: "leo" });
  await api.call("POST", `/join/${code}/add-me`, undefined, { name: "Maya" });

  const rows = await roster(await api.call("GET", `/assignments/${id}/students`, token));
  expect(rows.map((row) => [row.name, row.status])).toEqual([
    ["Leo", "waiting"],
    ["Maya", "listed"],
  ]);
});

test("the roster shows who has joined", async () => {
  const { code, token, id } = await published(["Maya", "Leo"]);
  await joined(await join(code, "Maya"));
  const rows = await roster(await api.call("GET", `/assignments/${id}/students`, token));
  expect(rows.map((row) => [row.name, row.status])).toEqual([
    ["Leo", "listed"],
    ["Maya", "joined"],
  ]);
});

test("a teacher cannot see or change another teacher's roster", async () => {
  const mine = await published(["Maya"]);
  const theirs = await published(["Leo"]);
  await api.call("POST", `/join/${theirs.code}/add-me`, undefined, { name: "Sam" });
  const rows = await roster(
    await api.call("GET", `/assignments/${theirs.id}/students`, theirs.token),
  );
  const sam = rows.find((row) => row.name === "Sam")?.id ?? "";

  expect((await api.call("GET", `/assignments/${theirs.id}/students`, mine.token)).status).toBe(
    404,
  );
  const add = await api.call("POST", `/assignments/${theirs.id}/students/${sam}/add`, mine.token);
  expect(add.status).toBe(404);
  // A student from another assignment cannot be added through mine.
  const cross = await api.call("POST", `/assignments/${mine.id}/students/${sam}/add`, mine.token);
  expect(cross.status).toBe(404);
});
