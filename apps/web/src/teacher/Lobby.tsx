import { type AssignmentId, formatJoinCode, type Roster } from "@autograder/shared";
import { useState } from "react";
import { call } from "../api.ts";
import { joinUrl, reportPath } from "../router.ts";
import { useRoster } from "./loading.ts";

/** What goes on the projector: the code, and the class filling up. */
export function Lobby(props: {
  readonly token: string;
  readonly id: AssignmentId;
  readonly code: string;
  readonly listed: boolean;
}) {
  const { token, id, code } = props;
  const [roster, setRoster] = useRoster(token, id);
  const [copied, setCopied] = useState(false);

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
