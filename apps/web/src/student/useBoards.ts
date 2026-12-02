import type { Draft, Mark } from "@autograder/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../api.ts";
import { forget, keep, readKept } from "./browser-store.ts";
import { boardsToOpen } from "./kept-boards.ts";

const KEEP_AFTER_MS = 300;
const SEND_EVERY_MS = 10_000;

type Boards = ReadonlyMap<string, readonly Mark[]>;

/**
 * The student's whiteboards, one for each problem. Each change is kept in this browser a moment
 * later, so a reload loses nothing. The server gets the whiteboard at most every ten seconds,
 * one save at a time, and at once when the page is hidden or closed, so another device has the
 * work too.
 */
export function useBoards(studentId: string) {
  const [boards, setBoards] = useState<Boards>(new Map());
  // The marks the server does not have yet, and the save time of the copy it does have.
  const unsent = useRef(new Map<string, readonly Mark[]>());
  const savedAt = useRef(new Map<string, number | null>());
  const keepTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sendTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sending = useRef(false);
  const lastSent = useRef(0);

  const keepAll = useRef(() => {
    for (const [problemId, marks] of unsent.current) {
      keep(studentId, problemId, { marks, basedOn: savedAt.current.get(problemId) ?? null });
    }
  });

  const sendOne = useRef(async (problemId: string, marks: readonly Mark[], leaving: boolean) => {
    const sent = await call(
      studentId,
      (client) => client.student.saveDraft({ params: { problemId }, payload: { marks } }),
      leaving,
    );
    // A save that failed stays unsent, and goes with the next one.
    if (sent._tag === "Failure") return;
    savedAt.current.set(problemId, sent.success.savedAt);
    const latest = unsent.current.get(problemId);
    if (latest === marks) {
      unsent.current.delete(problemId);
      forget(studentId, problemId);
      return;
    }
    // The student drew more while this was on its way. That work now follows this save.
    if (latest !== undefined)
      keep(studentId, problemId, { marks: latest, basedOn: sent.success.savedAt });
  });

  const send = useRef((leaving: boolean) => {
    clearTimeout(sendTimer.current);
    sendTimer.current = undefined;
    if (leaving) keepAll.current();
    if (unsent.current.size === 0) return;
    // One save at a time, so a slow server is never sent a pile of them.
    if (sending.current && !leaving) return;
    sending.current = true;
    lastSent.current = Date.now();
    const batch = [...unsent.current];
    Promise.all(batch.map(([problemId, marks]) => sendOne.current(problemId, marks, leaving))).then(
      () => {
        sending.current = false;
        if (unsent.current.size > 0) sendSoon.current();
      },
    );
  });

  const sendSoon = useRef(() => {
    if (sendTimer.current !== undefined || sending.current) return;
    const wait = Math.max(0, lastSent.current + SEND_EVERY_MS - Date.now());
    sendTimer.current = setTimeout(() => send.current(false), wait);
  });

  /** Opens the whiteboards the server has, with any work only this browser has on top. */
  const open = useCallback(
    (server: readonly Draft[]) => {
      const kept = readKept(studentId);
      const opened = boardsToOpen(server, kept);
      for (const problemId of kept.keys()) {
        if (opened.get(problemId)?.unsent !== true) forget(studentId, problemId);
      }
      const marks = new Map<string, readonly Mark[]>();
      for (const [problemId, board] of opened) {
        marks.set(problemId, board.marks);
        savedAt.current.set(problemId, board.savedAt);
        if (board.unsent) unsent.current.set(problemId, board.marks);
      }
      setBoards(marks);
      if (unsent.current.size > 0) sendSoon.current();
    },
    [studentId],
  );

  function draw(problemId: string, marks: readonly Mark[]) {
    setBoards((before) => new Map(before).set(problemId, marks));
    unsent.current.set(problemId, marks);
    clearTimeout(keepTimer.current);
    keepTimer.current = setTimeout(keepAll.current, KEEP_AFTER_MS);
    sendSoon.current();
  }

  /** Called when a problem is handed in: its whiteboard is no longer a draft. */
  function finish(problemId: string) {
    unsent.current.delete(problemId);
    forget(studentId, problemId);
  }

  useEffect(() => {
    const sendNow = send.current;
    const onLeave = () => sendNow(true);
    const onHide = () => {
      if (document.visibilityState === "hidden") sendNow(true);
    };
    window.addEventListener("pagehide", onLeave);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      document.removeEventListener("visibilitychange", onHide);
      clearTimeout(keepTimer.current);
      sendNow(true);
    };
  }, []);

  return { boards, open, draw, finish };
}
