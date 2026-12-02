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
