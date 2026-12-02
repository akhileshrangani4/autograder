import type { Mark } from "@autograder/shared";
import { useEffect, useRef, useState } from "react";
import { call } from "../api.ts";

const SAVE_AFTER_MS = 600;

type Boards = ReadonlyMap<string, readonly Mark[]>;

/**
 * The student's whiteboards, one for each problem. A whiteboard is saved a moment after each
 * change, and at once when the page is hidden or closed, so the work is still there after a
 * reload, or on another device.
 */
export function useBoards(studentId: string) {
  const [boards, setBoards] = useState<Boards>(new Map());
  const unsaved = useRef(new Map<string, readonly Mark[]>());
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useRef((leaving: boolean) => {
    for (const [problemId, marks] of unsaved.current) {
      call(
        studentId,
        (client) => client.student.saveDraft({ params: { problemId }, payload: { marks } }),
        leaving,
      );
    }
    unsaved.current.clear();
  });

  function draw(problemId: string, marks: readonly Mark[]) {
    setBoards((before) => new Map(before).set(problemId, marks));
    unsaved.current.set(problemId, marks);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save.current(false), SAVE_AFTER_MS);
  }

  useEffect(() => {
    const saveNow = save.current;
    const onLeave = () => saveNow(true);
    const onHide = () => {
      if (document.visibilityState === "hidden") saveNow(true);
    };
    window.addEventListener("pagehide", onLeave);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      document.removeEventListener("visibilitychange", onHide);
      saveNow(true);
    };
  }, []);

  return { boards, setBoards, draw };
}
