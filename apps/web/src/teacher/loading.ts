import type { Assignment, AssignmentId, Roster } from "@autograder/shared";
import { useEffect, useState } from "react";
import { call, follow } from "../api.ts";

/** One of the teacher's assignments, read once. It is "gone" when the link does not open it. */
export function useAssignment(token: string, id: AssignmentId) {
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

  return [assignment, setAssignment] as const;
}

/** The students in an assignment. The server sends the list again each time it changes. */
export function useRoster(token: string, id: AssignmentId) {
  const [roster, setRoster] = useState<Roster>([]);

  useEffect(
    () => follow(token, (client) => client.assignments.rosterLive({ params: { id } }), setRoster),
    [token, id],
  );

  return [roster, setRoster] as const;
}
