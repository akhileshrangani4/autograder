import { type AssignmentSummary, formatJoinCode } from "@autograder/shared";
import { useEffect, useState } from "react";
import { call } from "../api.ts";
import { editPath, newPath, reportPath, sharePath } from "../router.ts";
import { Footer } from "./Footer.tsx";
import { TopBar } from "./TopBar.tsx";

type Loaded = readonly AssignmentSummary[] | "loading" | "refused";

/** The teacher's home page: every assignment they have made. */
export function Home({ token }: { readonly token: string }) {
  const [assignments, setAssignments] = useState<Loaded>("loading");

  useEffect(() => {
    let current = true;
    call(token, (client) => client.assignments.list()).then((found) => {
      if (!current) return;
      if (found._tag === "Failure") {
        setAssignments("refused");
        return;
      }
      setAssignments(found.success);
    });
    return () => {
      current = false;
    };
  }, [token]);

  if (assignments === "loading") return <p className="page-note">Opening your assignments…</p>;
  if (assignments === "refused") {
    return (
      <p className="page-note">
        This link doesn't open a teacher page. Check that you copied all of it.
      </p>
    );
  }
  return (
    <main className="page">
      <TopBar token={token} />
      <div className="home-head">
        <h1>Your assignments</h1>
        <a className="button primary" href={newPath(token)}>
          New assignment
        </a>
      </div>
      <Assignments token={token} assignments={assignments} />
      <Footer />
    </main>
  );
}

function Assignments(props: {
  readonly token: string;
  readonly assignments: readonly AssignmentSummary[];
}) {
  if (props.assignments.length === 0) {
    return (
      <p className="empty">
        Nothing here yet. Make your first assignment and it will be waiting on this page, on any
        device you open your link from.
      </p>
    );
  }
  return (
    <ul className="assignment-list">
      {props.assignments.map((assignment) => (
        <li key={assignment.id}>
          <a className="assignment-title" href={editPath(props.token, assignment.id)}>
            {assignment.title}
          </a>
          <span className="assignment-count">{problemCount(assignment.problemCount)}</span>
          <Sharing token={props.token} assignment={assignment} />
        </li>
      ))}
    </ul>
  );
}

function problemCount(count: number): string {
  if (count === 1) return "1 problem";
  return `${count} problems`;
}

function Sharing(props: { readonly token: string; readonly assignment: AssignmentSummary }) {
  const { joinCode, id } = props.assignment;
  if (joinCode === null) {
    return (
      <a className="pill draft" href={sharePath(props.token, id)}>
        Draft: share it
      </a>
    );
  }
  return (
    <span className="pills">
      <a className="pill live" href={sharePath(props.token, id)}>
        Code {formatJoinCode(joinCode)}
      </a>
      <a className="pill" href={reportPath(props.token, id)}>
        Report
      </a>
    </span>
  );
}
