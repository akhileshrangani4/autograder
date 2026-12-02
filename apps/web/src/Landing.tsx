import { useState } from "react";
import { call } from "./api.ts";
import { joinPath, newPath } from "./router.ts";

export function Landing() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function start() {
    setBusy(true);
    setFailed(false);
    const made = await call("", (client) => client.teachers.create());
    if (made._tag === "Failure") {
      setBusy(false);
      setFailed(true);
      return;
    }
    window.location.hash = newPath(made.success.token);
  }

  return (
    <main className="landing">
      <div className="landing-words">
        <p className="wordmark">Autograder</p>
        <h1>Your class shows its work. It's graded before the bell.</h1>
        <p className="lede">
          Make a math assignment, share a code, and watch the scores come in while students solve on
          a whiteboard. Free, with no sign-up.
        </p>
        <button type="button" className="button primary large" onClick={start} disabled={busy}>
          Create an assignment
        </button>
        <StartFailed show={failed} />
        <p className="hint">
          Are you a student? <a href={joinPath()}>Join with a code</a>
        </p>
      </div>
      <Whiteboard />
    </main>
  );
}

function StartFailed({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p className="note bad" role="alert">
      That didn't work. Check your connection and try again.
    </p>
  );
}

/** A picture of what a student hands in. Decoration only. */
function Whiteboard() {
  return (
    <div className="board" aria-hidden="true">
      <p className="board-problem">Solve for x: 3x + 5 = 20</p>
      <p className="board-ink">3x + 5 = 20</p>
      <p className="board-ink second">3x = 15</p>
      <p className="board-ink third">x = 5</p>
      <p className="board-score">
        <span>3</span> / 3
      </p>
    </div>
  );
}
