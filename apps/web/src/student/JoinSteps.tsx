import type { JoinInfo } from "@autograder/shared";
import { type FormEvent, useState } from "react";

/** Where a student is on the way in. */
export type Step =
  | { readonly at: "name" }
  | { readonly at: "confirm"; readonly name: string }
  | { readonly at: "ask" }
  | { readonly at: "waiting"; readonly name: string };

/** The screen for each step: pick or type a name, confirm it, ask to be added, or wait. */
export function StepView(props: {
  readonly info: JoinInfo;
  readonly step: Step;
  readonly busy: boolean;
  readonly onName: (name: string) => void;
  readonly onConfirm: (name: string) => void;
  readonly onAsk: (name: string) => void;
  readonly onStep: (step: Step) => void;
}) {
  const { info, step, busy } = props;
  if (step.at === "confirm") {
    return (
      <>
        <h1>Continue as {step.name}?</h1>
        <p className="hint">Someone has already joined with this name. Is it you?</p>
        <div className="join-choices">
          <button
            type="button"
            className="button"
            onClick={() => props.onStep({ at: "name" })}
            disabled={busy}
          >
            No, go back
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => props.onConfirm(step.name)}
            disabled={busy}
          >
            Yes, that's me
          </button>
        </div>
      </>
    );
  }
  if (step.at === "waiting") {
    return (
      <>
        <h1>Hang tight, {step.name}</h1>
        <p className="hint">Your teacher has been asked to add you. You'll go in on your own.</p>
      </>
    );
  }
  if (step.at === "ask") {
    return (
      <>
        <h1>What's your name?</h1>
        <p className="hint">Your teacher will see it and add you.</p>
        <NameForm busy={busy} action="Ask to join" onName={props.onAsk} />
        <button type="button" className="text-button" onClick={() => props.onStep({ at: "name" })}>
          Back to the list
        </button>
      </>
    );
  }
  if (info.joinMode === "open") {
    return (
      <>
        <h1>What's your name?</h1>
        <NameForm busy={busy} action="Join" onName={props.onName} />
      </>
    );
  }
  return (
    <>
      <h1>Tap your name</h1>
      <ul className="name-list">
        {info.names.map((row) => (
          <li key={row.name}>
            <button
              type="button"
              className="name-button"
              onClick={() => props.onName(row.name)}
              disabled={busy}
            >
              {row.name}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="text-button" onClick={() => props.onStep({ at: "ask" })}>
        My name isn't here
      </button>
    </>
  );
}

function NameForm(props: {
  readonly busy: boolean;
  readonly action: string;
  readonly onName: (name: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const name = typed.trim();

  function go(event: FormEvent) {
    event.preventDefault();
    if (name !== "") props.onName(name);
  }

  return (
    <form className="join-form" onSubmit={go}>
      <input
        // biome-ignore lint/a11y/noAutofocus: the name is the only thing to do on this screen.
        autoFocus
        type="text"
        maxLength={60}
        autoComplete="off"
        placeholder="First and last name"
        aria-label="Your name"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <button type="submit" className="button primary large" disabled={props.busy || name === ""}>
        {props.action}
      </button>
    </form>
  );
}
