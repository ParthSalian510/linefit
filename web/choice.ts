/** Which parser to test after the text changed: the same one if it is still there, else the first. */
export function keepChoice(before: string[], at: number, after: string[]): number {
  if (at >= 0 && before.length === after.length) return at;
  return Math.max(0, after.indexOf(before[at] ?? ""));
}
