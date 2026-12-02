import { formatJoinCode, type JoinInfo, nameKey, parseJoinCode } from "@autograder/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Alert } from "../Alert.tsx";
import { call } from "../api.ts";
import { joinPath, workPath } from "../router.ts";
import { type Step, StepView } from "./JoinSteps.tsx";

/** How a student gets in: the code off the board, then their name. No account. */
export function Join({ code }: { readonly code: string | undefined }) {
  if (code === undefined) return <EnterCode problem={undefined} />;
  return <JoinClass key={code} code={code} />;
}

function Frame(props: { readonly children: React.ReactNode }) {
  return (
    <main className="join">
      <a className="wordmark" href="#/">
        Autograder
      </a>
      {props.children}
    </main>
  );
}

function EnterCode({ problem }: { readonly problem: string | undefined }) {
  const [typed, setTyped] = useState("");
  const [notACode, setNotACode] = useState(false);

  function go(event: FormEvent) {
    event.preventDefault();
    const code = parseJoinCode(typed);
    if (code === undefined) {
      setNotACode(true);
      return;
    }
    window.location.hash = joinPath(code);
  }

  return (
    <Frame>
      <h1>Type the code on the board</h1>
      <Alert message={problem} />
      <form className="join-form" onSubmit={go}>
        <input
          // biome-ignore lint/a11y/noAutofocus: the code is the only thing to do on this screen.
          autoFocus
          className="code-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={7}
          placeholder="000 000"
          aria-label="Join code"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <button type="submit" className="button primary large">
          Next
        </button>
      </form>
      <Alert message={codeProblem(notACode)} />
    </Frame>
  );
}

function codeProblem(notACode: boolean): string | undefined {
  if (notACode) return "A code is six numbers, like 419 946.";
  return undefined;
}

function JoinClass({ code }: { readonly code: string }) {
  const [info, setInfo] = useState<JoinInfo | "loading" | "missing">("loading");
  const [step, setStep] = useState<Step>({ at: "name" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let current = true;
    async function load() {
      const found = await call("", (client) => client.join.info({ params: { code } }));
      if (!current) return;
      if (found._tag === "Failure") {
        // Only a first look that finds nothing means a wrong code. Later misses are the network.
        setInfo((before) => missingIfNew(before));
        if (listSeen) timer = setTimeout(load, 3000);
        return;
      }
      setInfo(found.success);
      // A class list changes as the teacher adds students, so keep looking. Nothing else does.
      listSeen = found.success.joinMode === "list";
      if (listSeen) timer = setTimeout(load, 3000);
    }
    let listSeen = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [code]);

  async function enter(name: string, resume: boolean) {
    setBusy(true);
    setProblem(undefined);
    const joined = await call("", (client) =>
      client.join.join({ params: { code }, payload: { name, resume } }),
    );
    setBusy(false);
    if (joined._tag === "Success") {
      window.location.hash = workPath(joined.success.studentId);
      return;
    }
    const why = tagOf(joined.failure);
    if (why === "NameInUse") {
      setStep({ at: "confirm", name });
      return;
    }
    setProblem(joinProblem(why));
  }

  async function askToBeAdded(name: string) {
    setBusy(true);
    setProblem(undefined);
    const asked = await call("", (client) =>
      client.join.addMe({ params: { code }, payload: { name } }),
    );
    setBusy(false);
    if (asked._tag === "Failure") {
      setProblem(joinProblem(tagOf(asked.failure)));
      return;
    }
    setStep({ at: "waiting", name });
  }

  // Once the teacher has added a waiting student, their name is on the list and they go in.
  const waitingFor = waitingName(step);
  const added =
    typeof info !== "string" &&
    waitingFor !== undefined &&
    info.names.some((row) => nameKey(row.name) === nameKey(waitingFor));
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, when the name appears.
  useEffect(() => {
    if (added && waitingFor !== undefined) enter(waitingFor, false);
  }, [added]);

  if (info === "loading") return <p className="page-note">Finding your class…</p>;
  if (info === "missing") {
    return (
      <EnterCode
        problem={`${formatJoinCode(code)} didn't open a class. Check the code and try again.`}
      />
    );
  }

  return (
    <Frame>
      <p className="join-class">{info.title}</p>
      <StepView
        info={info}
        step={step}
        busy={busy}
        onName={(name) => enter(name, false)}
        onConfirm={(name) => enter(name, true)}
        onAsk={askToBeAdded}
        onStep={(next) => {
          setProblem(undefined);
          setStep(next);
        }}
      />
      <Alert message={problem} />
    </Frame>
  );
}

function missingIfNew(before: JoinInfo | "loading" | "missing"): JoinInfo | "loading" | "missing" {
  if (before === "loading") return "missing";
  return before;
}

function waitingName(step: Step): string | undefined {
  if (step.at === "waiting") return step.name;
  return undefined;
}

function tagOf(failure: unknown): string {
  if (typeof failure === "object" && failure !== null && "_tag" in failure) {
    return String(failure._tag);
  }
  return "";
}

function joinProblem(why: string): string {
  if (why === "ClassFull") return "This class is full. Tell your teacher.";
  if (why === "NotOnList") return "That name isn't on the class list. Tell your teacher.";
  if (why === "JoinCodeNotFound") return "This code has stopped working. Ask your teacher for it.";
  return "That didn't work. Check your connection and try again.";
}
