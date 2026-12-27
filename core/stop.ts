/* Finds where a line stops fitting: the longest beginning of the pattern that still matches, cut only between whole parts. */
import { translate, type Part } from "./translate.ts";
import type { Parser } from "./types.ts";

export interface Stop {
  /** Position in the line, counted the way JavaScript counts. */
  at: number;
  /** "end": the line ran out. "nowhere": an open pattern whose very first part is not in the line. */
  where: "here" | "end" | "nowhere";
  wants: { kind: "text" | "pattern"; text: string } | { kind: "lineEnd" };
  /** The field being read, or else the next one. Null when no field is left. */
  field: string | null;
  /** True when the wanted part belongs to that field, false when it comes before it. */
  inField: boolean;
  /** Fields of an optional part that could have come here, but did not fit either. */
  skipped: string[];
}

interface Step {
  /** Everything before this part, as a complete pattern. */
  before: string;
  part: Part;
  field: string | null;
}

/** Prepares a parser once. The answer is null when the pattern matches, or when the spot cannot be worked out. */
export function makeStopFinder(parser: Parser): (line: string) => Stop | null {
  if (parser.format !== "regex") return () => null;
  const { regex, flags, parts } = translate(parser.regex!, true);
  if (!parts) return () => null;
  const steps = open(parts, "", "", null);
  const compiled: RegExp[] = [];
  const reach = (n: number, line: string) => (compiled[n] ??= new RegExp(steps[n]!.before, flags)).exec(line);

  return (line) => {
    if (regex.test(line)) return null;
    // If a longer beginning matches, every shorter one does too, so halving finds the last one.
    let low = 0;
    let high = steps.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (reach(middle, line)) low = middle;
      else high = middle - 1;
    }
    const match = reach(low, line)!;
    const at = match.index + match[0].length;
    const { part, field } = steps[low]!;
    const own = field ?? part.fields[0] ?? null;
    return {
      at,
      where: low === 0 ? "nowhere" : at === line.length ? "end" : "here",
      wants: wanted(steps, low),
      field: own ?? nextField(steps, low),
      inField: own !== null,
      skipped: steps[low - 1]?.part.optional ? steps[low - 1]!.part.fields.filter((f) => match.groups?.[f] === undefined) : [],
    };
  };
}

/** Lists every part in reading order, going inside groups that are read exactly once. */
function open(parts: Part[], before: string, close: string, field: string | null): Step[] {
  const steps: Step[] = [];
  for (const part of parts) {
    if (part.group) steps.push(...open(part.group.parts, before + part.group.open, `)${close}`, part.group.field ?? field));
    else steps.push({ before: before + close, part, field });
    before += part.js;
  }
  return steps;
}

function wanted(steps: Step[], from: number): Stop["wants"] {
  const { part, field } = steps[from]!;
  if (part.source === "$" || part.source === "\\z" || part.source === "\\Z") return { kind: "lineEnd" };
  // Show (?<name>...) and (?:...) without their wrapping.
  if (part.char === null) return { kind: "pattern", text: part.source.replace(/^\(\?(?:<\w+>|:)([^]*)\)$/, "$1") };
  let text = "";
  for (let i = from; steps[i]?.part.char != null && steps[i]!.field === field; i++) text += steps[i]!.part.char;
  return { kind: "text", text };
}

function nextField(steps: Step[], from: number): string | null {
  const later = steps.slice(from + 1);
  const next = later.find((s) => s.field ?? (!s.part.optional && s.part.fields[0])) ?? later.find((s) => s.part.fields[0]);
  return next ? next.field ?? next.part.fields[0]! : null;
}

/** The message shown to people. */
export function describeStop(stop: Stop): string {
  if (stop.wants.kind === "lineEnd") {
    return `Expected the line to end here${stop.skipped.length ? `, or the optional part with ${stop.skipped.join(" and ")} to fit` : ""}.`;
  }
  const what = `\`${stop.wants.text}\``;
  const near = stop.field === null ? "" : `${stop.inField ? "for" : "before"} the field ${stop.field}`;
  if (stop.where === "nowhere") return `Found ${what} nowhere in this line.${near && ` It comes ${stop.inField ? "first, " : ""}${near}.`}`;
  if (stop.where === "end") return `The line ends here, but the parser still wants ${what}${near && ` ${near}`}.`;
  return `Expected ${what} here${near && `, ${near}`}.`;
}
