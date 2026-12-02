/**
 * The names a teacher pasted, one per line: trimmed, with blank lines dropped and a repeated
 * name kept once, whatever its capital letters.
 */
export function parseNames(pasted: string): readonly string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const line of pasted.split("\n")) {
    const name = line.trim();
    const key = name.toLowerCase();
    if (name === "" || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}
