import { type Assignment, AssignmentId } from "@autograder/shared";
import { editPath } from "../router.ts";
import { HowToJoin } from "./HowToJoin.tsx";
import { Lobby } from "./Lobby.tsx";
import { useAssignment } from "./loading.ts";
import { TopBar } from "./TopBar.tsx";

/** Sharing an assignment: first choose how students join, then show the code to the class. */
export function Share(props: { readonly token: string; readonly id: string }) {
  const { token } = props;
  const id = AssignmentId.make(props.id);
  const [assignment, setAssignment] = useAssignment(token, id);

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
