// The few HTTP calls a run makes. Failures come back as values: a status of 0 means the
// request never got an answer.

const LOAD_TEST_HEADER = "x-load-test-key";
const REQUEST_LIMIT_MS = 15_000;

export type Reply = { readonly status: number; readonly body: unknown };

export type Caller = {
  /** A student id or a teacher's link token. */
  readonly token?: string;
  readonly loadTestKey?: string;
};

function headersFor(caller: Caller): Headers {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (caller.token !== undefined) headers.set("Authorization", `Bearer ${caller.token}`);
  if (caller.loadTestKey !== undefined) headers.set(LOAD_TEST_HEADER, caller.loadTestKey);
  return headers;
}

/** One request. Never throws. */
export async function send(
  base: string,
  method: "GET" | "POST" | "PUT",
  path: string,
  caller: Caller = {},
  body?: unknown,
): Promise<Reply> {
  const init: RequestInit = {
    method,
    headers: headersFor(caller),
    signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  try {
    const response = await fetch(base + path, init);
    const text = await response.text();
    if (text === "") return { status: response.status, body: undefined };
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: 0, body: undefined };
  }
}

/** Sends again, after a short wait, while the request gets no answer or a server error. */
export async function sendWithRetry(
  attempt: () => Promise<Reply>,
  tries = 4,
): Promise<{ reply: Reply; attempts: number }> {
  let reply = await attempt();
  let attempts = 1;
  while (attempts < tries && (reply.status === 0 || reply.status >= 500)) {
    await Bun.sleep(500 * attempts);
    reply = await attempt();
    attempts++;
  }
  return { reply, attempts };
}

/**
 * Holds a connection open and passes on each event until `signal` aborts or the connection
 * ends. Never throws. Returns true if it connected.
 */
export async function follow(
  base: string,
  path: string,
  caller: Caller,
  signal: AbortSignal,
  onEvent: (event: unknown) => void,
): Promise<boolean> {
  try {
    const response = await fetch(base + path, { headers: headersFor(caller), signal });
    if (response.status !== 200 || response.body === null) return false;
    const decoder = new TextDecoder();
    let unread = "";
    for await (const chunk of response.body) {
      unread += decoder.decode(chunk, { stream: true });
      let end = unread.indexOf("\n\n");
      while (end >= 0) {
        const data = unread
          .slice(0, end)
          .split("\n")
          .find((part) => part.startsWith("data:"));
        unread = unread.slice(end + 2);
        if (data !== undefined) onEvent(JSON.parse(data.slice(5)));
        end = unread.indexOf("\n\n");
      }
    }
    return true;
  } catch {
    return true;
  }
}
