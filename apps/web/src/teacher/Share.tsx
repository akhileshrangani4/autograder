import {
  type Assignment,
  AssignmentId,
  type ClassList,
  formatJoinCode,
  MAX_STUDENTS,
  type PublishRequest,
  type Roster,
} from "@autograder/shared";
import { useCallback, useEffect, useState } from "react";
import { call } from "../api.ts";
import { editPath, joinUrl, reportPath } from "../router.ts";
import { parseNames } from "./class-names.ts";
import { TopBar } from "./TopBar.tsx";

const LOOK_EVERY_MS = 3000;
const NEW_LIST = "new";

/** Sharing an assignment: first choose how students join, then show the code to the class. */
export function Share(props: { readonly token: string; readonly id: string }) {
  const { token } = props;
  const id = AssignmentId.make(props.id);
  const [assignment, setAssignment] = useState<Assignment | "loading" | "gone">("loading");

  useEffect(() => {
    let current = true;
    call(token, (client) => client.assignments.get({ params: { id } })).then((found) => {
      if (!current) return;
      if (found._tag === "Failure") {
        setAssignment("gone");
        return;
      }
      setAssignment(found.success);
    });
    return () => {
      current = false;
    };
  }, [token, id]);

  if (assignment === "loading") return <p className="page-note">Opening your assignment…</p>;
  if (assignment === "gone") {
    return (
      <p className="page-note">
        This assignment can't be opened with this link. Check that you copied all of it.
      </p>
    );
  }
  return (
    <main className="page">
      <TopBar token={token} />
      <p className="crumb">
        <a href={editPath(token, id)}>{assignment.title}</a>
      </p>
      <Stage token={token} assignment={assignment} onPublished={setAssignment} />
    </main>
  );
}

function Stage(props: {
  readonly token: string;
  readonly assignment: Assignment;
  readonly onPublished: (assignment: Assignment) => void;
}) {
  const { assignment } = props;
  if (assignment.joinCode === null) {
    return <HowToJoin token={props.token} id={assignment.id} onPublished={props.onPublished} />;
  }
  return (
    <Lobby
      token={props.token}
      id={assignment.id}
      code={assignment.joinCode}
      listed={assignment.joinMode === "list"}
    />
  );
}

/** The teacher's one choice before sharing: a class list to pick from, or names typed freely. */
function HowToJoin(props: {
  readonly token: string;
  readonly id: AssignmentId;
  readonly onPublished: (assignment: Assignment) => void;
}) {
  const { token, id } = props;
  const [mode, setMode] = useState<"list" | "open">("open");
  const [lists, setLists] = useState<readonly ClassList[]>([]);
  const [picked, setPicked] = useState(NEW_LIST);
  const [listName, setListName] = useState("");
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    let current = true;
    call(token, (client) => client.classLists.list()).then((found) => {
      if (!current || found._tag === "Failure") return;
      setLists(found.success);
      const first = found.success[0];
      if (first !== undefined) setPicked(first.id);
    });
    return () => {
      current = false;
    };
  }, [token]);

  const names = parseNames(pasted);

  /** The publish request, or a sentence saying what is still missing. */
  async function request(): Promise<PublishRequest | string> {
    if (mode === "open") return { joinMode: "open" };
    const saved = lists.find((list) => list.id === picked);
    if (saved !== undefined) return { joinMode: "list", classListId: saved.id };
    if (listName.trim() === "") return "Give the class list a name, such as Period 3.";
    if (names.length === 0) return "Paste your students' names, one on each line.";
    if (names.length > MAX_STUDENTS) return `A class list holds ${MAX_STUDENTS} names at most.`;
    const made = await call(token, (client) =>
      client.classLists.create({ payload: { name: listName.trim(), names } }),
    );
    if (made._tag === "Failure")
      return "That class list didn't save. Check the names and try again.";
    return { joinMode: "list", classListId: made.success.id };
  }

  async function publish() {
    setBusy(true);
    setFailure(undefined);
    const payload = await request();
    if (typeof payload === "string") {
      setBusy(false);
      setFailure(payload);
      return;
    }
    const published = await call(token, (client) =>
      client.assignments.publish({ params: { id }, payload }),
    );
    setBusy(false);
    if (published._tag === "Failure") {
      setFailure("That didn't work. Try again.");
      return;
    }
    props.onPublished(published.success);
  }

  return (
    <section className="how-to-join">
      <h1>How will students join?</h1>
      <div className="choices">
        <Choice
          picked={mode === "open"}
          onPick={() => setMode("open")}
          title="They type their own name"
          detail="The fastest start. Nothing to set up."
        />
        <Choice
          picked={mode === "list"}
          onPick={() => setMode("list")}
          title="They pick their name from a class list"
          detail="No typos, and the report shows who hasn't started."
        />
      </div>
      <ListFields
        show={mode === "list"}
        lists={lists}
        picked={picked}
        listName={listName}
        pasted={pasted}
        count={names.length}
        onPick={setPicked}
        onListName={setListName}
        onPasted={setPasted}
      />
      <div className="share-foot">
        <button type="button" className="button primary large" onClick={publish} disabled={busy}>
          Get the join code
        </button>
        <Failure message={failure} />
      </div>
    </section>
  );
}

function Choice(props: {
  readonly picked: boolean;
  readonly onPick: () => void;
  readonly title: string;
  readonly detail: string;
}) {
  return (
    <label className="choice">
      <input type="radio" name="join-mode" checked={props.picked} onChange={props.onPick} />
      <span className="choice-title">{props.title}</span>
      <span className="choice-detail">{props.detail}</span>
    </label>
  );
}

function ListFields(props: {
  readonly show: boolean;
  readonly lists: readonly ClassList[];
  readonly picked: string;
  readonly listName: string;
  readonly pasted: string;
  readonly count: number;
  readonly onPick: (id: string) => void;
  readonly onListName: (name: string) => void;
  readonly onPasted: (text: string) => void;
}) {
  if (!props.show) return null;
  return (
    <div className="list-fields">
      <SavedLists lists={props.lists} picked={props.picked} onPick={props.onPick} />
      <NewList
        show={props.picked === NEW_LIST}
        listName={props.listName}
        pasted={props.pasted}
        count={props.count}
        onListName={props.onListName}
        onPasted={props.onPasted}
      />
    </div>
  );
}

function SavedLists(props: {
  readonly lists: readonly ClassList[];
  readonly picked: string;
  readonly onPick: (id: string) => void;
}) {
  if (props.lists.length === 0) return null;
  return (
    <label className="field">
      <span>Class list</span>
      <select value={props.picked} onChange={(event) => props.onPick(event.target.value)}>
        {props.lists.map((list) => (
          <option key={list.id} value={list.id}>
            {list.name} ({list.names.length})
          </option>
        ))}
        <option value={NEW_LIST}>A new list…</option>
      </select>
    </label>
  );
}

function NewList(props: {
  readonly show: boolean;
  readonly listName: string;
  readonly pasted: string;
  readonly count: number;
  readonly onListName: (name: string) => void;
  readonly onPasted: (text: string) => void;
}) {
  if (!props.show) return null;
  return (
    <>
      <label className="field">
        <span>Name this list, so you can use it again</span>
        <input
          type="text"
          maxLength={60}
          value={props.listName}
          placeholder="Period 3"
          onChange={(event) => props.onListName(event.target.value)}
        />
      </label>
      <label className="field">
        <span>Students, one on each line ({props.count})</span>
        <textarea
          rows={8}
          value={props.pasted}
          placeholder={"Maya Okafor\nLeo Tran\nSam Rivera"}
          onChange={(event) => props.onPasted(event.target.value)}
        />
      </label>
    </>
  );
}

/** What goes on the projector: the code, and the class filling up. */
function Lobby(props: {
  readonly token: string;
  readonly id: AssignmentId;
  readonly code: string;
  readonly listed: boolean;
}) {
  const { token, id, code } = props;
  const [roster, setRoster] = useState<Roster>([]);
  const [copied, setCopied] = useState(false);

  const look = useCallback(async () => {
    const found = await call(token, (client) => client.assignments.roster({ params: { id } }));
    if (found._tag === "Success") setRoster(found.success);
  }, [token, id]);

  useEffect(() => {
    look();
    const timer = setInterval(look, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [look]);

  async function add(studentId: Roster[number]["id"]) {
    const added = await call(token, (client) =>
      client.assignments.addStudent({ params: { id, studentId } }),
    );
    if (added._tag === "Success") setRoster(added.success);
  }

  async function copy() {
    await navigator.clipboard.writeText(joinUrl(code));
    setCopied(true);
  }
  let copyLabel = "Copy the join link";
  if (copied) copyLabel = "Copied";

  const here = roster.filter((student) => student.status === "joined");
  const notYet = roster.filter((student) => student.status === "listed");
  const waiting = roster.filter((student) => student.status === "waiting");

  return (
    <section className="lobby">
      <p className="lobby-where">
        Go to <strong>{window.location.host}</strong> and enter
      </p>
      <p className="join-code">{formatJoinCode(code)}</p>
      <button type="button" className="text-button" onClick={copy}>
        {copyLabel}
      </button>

      <a className="button primary" href={reportPath(token, id)}>
        See the report
      </a>
      <Waiting students={waiting} onAdd={add} />

      <h2 className="lobby-count">
        {hereCount(here.length, here.length + notYet.length, props.listed)}
      </h2>
      <ul className="chips">
        {here.map((student) => (
          <li key={student.id} className="chip here">
            {student.name}
          </li>
        ))}
        {notYet.map((student) => (
          <li key={student.id} className="chip">
            {student.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

function hereCount(here: number, all: number, listed: boolean): string {
  if (listed) return `${here} of ${all} here`;
  if (here === 0) return "Nobody here yet";
  return `${here} here`;
}

function Waiting(props: {
  readonly students: Roster;
  readonly onAdd: (id: Roster[number]["id"]) => void;
}) {
  if (props.students.length === 0) return null;
  return (
    <div className="waiting">
      <h2>Not on your list</h2>
      <ul>
        {props.students.map((student) => (
          <li key={student.id}>
            <span>{student.name}</span>
            <button type="button" className="button" onClick={() => props.onAdd(student.id)}>
              Add
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Failure({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p className="note bad" role="alert">
      {message}
    </p>
  );
}
