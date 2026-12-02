import type { StudentAssignment, StudentScore } from "@autograder/shared";
import { useEffect, useRef, useState } from "react";
import { follow } from "../api.ts";
import type { Scores } from "./progress.ts";

const SHOW_ARRIVAL_MS = 5000;

export type Arrival = {
  readonly problemNumber: number;
  readonly score: number;
  readonly points: number;
};

/**
 * The student's scores, kept up to date over a held-open connection. `arrival` is set for a
 * few seconds when the score comes in for a problem handed in on this visit. `onReopen` runs
 * when the teacher clears an attempt, before that problem's score is removed.
 */
export function useScores(
  studentId: string,
  problems: StudentAssignment["problems"],
  onReopen: (problemId: string) => void,
) {
  const [scores, setScores] = useState<Scores>(new Map());
  const [arrival, setArrival] = useState<Arrival>();
  const handedIn = useRef(new Set<string>());
  const latestProblems = useRef(problems);
  latestProblems.current = problems;
  const latestOnReopen = useRef(onReopen);
  latestOnReopen.current = onReopen;

  useEffect(() => {
    function onScore(score: StudentScore) {
      if (score.state === "reset") {
        // The teacher cleared this attempt. The whiteboard opens again with the saved work.
        setScores((before) => {
          const next = new Map(before);
          next.delete(score.problemId);
          return next;
        });
        setArrival(undefined);
        latestOnReopen.current(score.problemId);
        return;
      }
      setScores((before) => new Map(before).set(score.problemId, score));
      if (score.state !== "graded" || score.score === null) return;
      if (!handedIn.current.delete(score.problemId)) return;
      const index = latestProblems.current.findIndex((problem) => problem.id === score.problemId);
      const problem = latestProblems.current[index];
      if (problem === undefined) return;
      setArrival({ problemNumber: index + 1, score: score.score, points: problem.points });
    }
    return follow(studentId, (client) => client.student.scores(), onScore);
  }, [studentId]);

  useEffect(() => {
    if (arrival === undefined) return;
    const timer = setTimeout(() => setArrival(undefined), SHOW_ARRIVAL_MS);
    return () => clearTimeout(timer);
  }, [arrival]);

  function recordHandIn(receipt: StudentScore) {
    handedIn.current.add(receipt.problemId);
    // The live connection may already have brought the score. Never overwrite it with less.
    setScores((before) => {
      if (before.has(receipt.problemId)) return before;
      return new Map(before).set(receipt.problemId, receipt);
    });
  }

  return { scores, arrival, recordHandIn };
}
