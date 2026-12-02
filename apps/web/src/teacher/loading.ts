import type { Assignment, AssignmentId, Roster } from "@autograder/shared";
import { useEffect, useState } from "react";
import { call } from "../api.ts";

const LOOK_EVERY_MS = 3000;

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

/** The students in an assignment. Students keep joining, so the list is read again every few seconds. */
export function useRoster(token: string, id: AssignmentId) {
  const [roster, setRoster] = useState<Roster>([]);

  useEffect(() => {
    let current = true;
    async function look() {
      const found = await call(token, (client) => client.assignments.roster({ params: { id } }));
      if (current && found._tag === "Success") setRoster(found.success);
    }
    look();
    const timer = setInterval(look, LOOK_EVERY_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [token, id]);

  return [roster, setRoster] as const;
}
