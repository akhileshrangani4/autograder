// Counts how often each key has acted in the last hour. Pure: the caller passes the time.

const HOUR_MS = 60 * 60 * 1000;

/** The times, in milliseconds, at which each key acted within the last hour. */
export type Uses = Map<string, readonly number[]>;

/**
 * Records one more use for `key` and returns true, or returns false when the key has already
 * acted `limit` times in the hour before `now`.
 */
export function allow(uses: Uses, key: string, limit: number, now: number): boolean {
  const recent = (uses.get(key) ?? []).filter((time) => time > now - HOUR_MS);
  if (recent.length >= limit) {
    uses.set(key, recent);
    return false;
  }
  uses.set(key, [...recent, now]);
  return true;
}

/**
 * The address a request came from. The deployed app sits behind Cloudflare, which sets
 * `cf-connecting-ip` itself, so a caller cannot choose it. `x-forwarded-for` can be written by
 * the caller and is only used where there is no proxy, as in local runs and tests.
 */
export function callerAddress(
  headers: Readonly<Record<string, string | undefined>>,
  remote: string | undefined,
): string {
  const forwarded = headers["x-forwarded-for"]?.split(",")[0]?.trim();
  return headers["cf-connecting-ip"] ?? forwarded ?? remote ?? "unknown";
}
