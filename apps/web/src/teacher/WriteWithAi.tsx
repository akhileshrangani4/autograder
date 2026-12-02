import {
  type AssignmentDraft,
  MAX_WRITTEN_PROBLEMS,
  type WritingRequest,
} from "@autograder/shared";
import { useState } from "react";
import { call } from "../api.ts";

type Source = "topic" | "problems";

const FAILURES: Record<string, string> = {
  TooManyRequests:
    "That's a lot of writing for one hour. Try again in a while, or type the problems in.",
  WritingFailed: "The AI couldn't write that. Try again, or word it differently.",
};

/** Asks AI for a draft and hands it to the editor. Nothing is saved here. */
export function WriteWithAi(props: {
  readonly token: string;
  readonly onWritten: (draft: AssignmentDraft) => void;
}) {
  const [source, setSource] = useState<Source>("topic");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(5);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  let request: WritingRequest = { from: "topic", topic: topic.trim(), count };
  let ready = topic.trim() !== "";
  if (source === "problems") {
    request = { from: "problems", text: text.trim() };
    ready = text.trim() !== "";
  }

  async function write() {
    setBusy(true);
    setFailure(undefined);
    const written = await call(props.token, (client) =>
      client.assignments.write({ payload: request }),
    );
    setBusy(false);
    if (written._tag === "Failure") {
      setFailure(FAILURES[written.failure._tag] ?? "That didn't work. Try again.");
      return;
    }
    props.onWritten(written.success);
  }

  return (
    <section className="ai" aria-label="Have AI write it">
      <div className="ai-head">
        <h2>Have AI write it</h2>
        <div className="tabs" role="tablist">
          <Tab current={source} value="topic" onPick={setSource}>
            From a topic
          </Tab>
          <Tab current={source} value="problems" onPick={setSource}>
            From my problems
          </Tab>
        </div>
      </div>
      <Fields
        source={source}
        topic={topic}
        count={count}
        text={text}
        onTopic={setTopic}
        onCount={setCount}
        onText={setText}
      />
      <div className="ai-foot">
        <button type="button" className="button" onClick={write} disabled={busy || !ready}>
          <WriteLabel busy={busy} source={source} />
        </button>
        <p className="hint">You can change every word afterwards.</p>
      </div>
      <Failure message={failure} />
    </section>
  );
}

function Tab(props: {
  readonly current: Source;
  readonly value: Source;
  readonly onPick: (value: Source) => void;
  readonly children: string;
}) {
  const selected = props.current === props.value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className="tab"
      onClick={() => props.onPick(props.value)}
    >
      {props.children}
    </button>
  );
}

function Fields(props: {
  readonly source: Source;
  readonly topic: string;
  readonly count: number;
  readonly text: string;
  readonly onTopic: (value: string) => void;
  readonly onCount: (value: number) => void;
  readonly onText: (value: string) => void;
}) {
  if (props.source === "problems") {
    return (
      <label className="field">
        <span>Paste your problems. AI adds the answers and rubrics and keeps your wording.</span>
        <textarea
          rows={5}
          maxLength={8000}
          value={props.text}
          placeholder={"1. Solve for x: 3x + 5 = 20\n2. Simplify 3(x + 4) - 2x"}
          onChange={(event) => props.onText(event.target.value)}
        />
      </label>
    );
  }
  const counts = Array.from({ length: MAX_WRITTEN_PROBLEMS }, (_, index) => index + 1);
  return (
    <div className="ai-topic">
      <label className="field grow">
        <span>Topic</span>
        <input
          type="text"
          maxLength={200}
          value={props.topic}
          placeholder="Two-step linear equations, grade 7"
          onChange={(event) => props.onTopic(event.target.value)}
        />
      </label>
      <label className="field">
        <span>Problems</span>
        <select value={props.count} onChange={(event) => props.onCount(Number(event.target.value))}>
          {counts.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function WriteLabel({ busy, source }: { busy: boolean; source: Source }) {
  if (busy) return "Writing…";
  if (source === "problems") return "Add answers and rubrics";
  return "Write problems";
}

function Failure({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p className="note bad" role="alert">
      {message}
    </p>
  );
}
