/** Makes broken copies of good lines, the same ones every run, to look for differences nobody thought of. */
export function damage(lines: string[], perLine: number): string[] {
  let seed = 20261227;
  const pick = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const odd = [..." \t\"'[]{}<>()-_.:,/\\%=0179azAZé🙂न\u00a0"];
  const out: string[] = [];
  for (const line of lines) {
    for (let k = 0; k < perLine; k++) {
      const c = [...line];
      for (let times = 1 + pick(3); times > 0; times--) {
        const at = pick(c.length + 1);
        const what = pick(5);
        if (what === 0) c.splice(at, 1 + pick(4));
        else if (what === 1) c.splice(at, 0, odd[pick(odd.length)]!);
        else if (what === 2) c[Math.min(at, c.length - 1)] = odd[pick(odd.length)]!;
        else if (what === 3) c.splice(at, 0, ...c.slice(at, at + 1 + pick(6)));
        else c.length = Math.min(c.length, at + 1);
      }
      // The tail input removes one carriage return at the end, before parsing.
      const made = c.join("").replace(/\r+$/, "");
      if (made.trim() !== "") out.push(made);
    }
  }
  return out;
}
