const JOIN_CODE_PATTERN = /^\d{6}$/;

/** Students copy the code off a projector, where it is shown in two groups ("419 946"). */
export function parseJoinCode(input: string): string | undefined {
  const digits = input.replace(/\s+/g, "");
  if (!JOIN_CODE_PATTERN.test(digits)) return undefined;
  return digits;
}

export function formatJoinCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}
