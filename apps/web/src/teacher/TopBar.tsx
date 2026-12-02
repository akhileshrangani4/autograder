import { useState } from "react";
import { homePath } from "../router.ts";

/** The top of every teacher page: the way home, and a reminder that the link is the key. */
export function TopBar({ token }: { readonly token: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    const home = `${window.location.origin}${window.location.pathname}${homePath(token)}`;
    await navigator.clipboard.writeText(home);
    setCopied(true);
  }
  let label = "Copy my link";
  if (copied) label = "Copied";
  return (
    <header className="top-bar">
      <a className="wordmark" href={homePath(token)}>
        Autograder
      </a>
      <p className="keep-link">
        Your link is your key. Keep it to come back from any device.
        <button type="button" className="text-button" onClick={copy}>
          {label}
        </button>
      </p>
    </header>
  );
}
