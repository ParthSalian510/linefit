/* What the page, and later a command line, needs on top of matching: splitting text, and a reason for every miss. */
import { makeFitter } from "./fit.ts";
import { describeStop, makeStopFinder } from "./stop.ts";
import { translate } from "./translate.ts";
import type { Fit, Parser } from "./types.ts";

export const MAX_LINES = 10_000;
export const MAX_BYTES = 5 * 1024 * 1024;

export interface Line { n: number; text: string }
export type Checked = Extract<Fit, { fits: true }> | { fits: false; why: string; at: number | null };

/** Cuts text into lines the way Fluent Bit's tail input does. Empty lines are left out. */
export function splitLines(text: string): { lines: Line[]; cut: boolean } {
  const lines: Line[] = [];
  let n = 0;
  for (const raw of text.split("\n")) {
    n++;
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line === "") continue;
    if (lines.length === MAX_LINES) return { lines, cut: true };
    lines.push({ n, text: line });
  }
  return { lines, cut: false };
}

/** Prepares a parser once, then explains each line. Throws Refused when the parser is not understood. */
export function makeChecker(parser: Parser, now = new Date()): (line: string) => Checked {
  const fit = makeFitter(parser, now);
  const findStop = makeStopFinder(parser);
  const matches = parser.format === "regex" ? translate(parser.regex!).regex : null;
  return (line) => {
    const result = fit(line);
    if (result.fits) return result;
    const stop = findStop(line);
    if (stop) return { fits: false, why: describeStop(stop), at: stop.where === "nowhere" ? null : stop.at };
    const why = result.unsure ?? result.why
      ?? (parser.format === "json" ? "Not a single JSON object."
        : matches!.test(line) ? "The pattern matches but catches no field, so Fluent Bit rejects the line."
        : "Does not fit. The pattern is an either-or, so there is no single spot to point at.");
    return { fits: false, why, at: null };
  };
}

/** Problems that can be seen in the parser itself, before any line is read. */
export function parserWarnings(parser: Parser): string[] {
  if (parser.format === "logfmt" && Object.keys(parser.types).length) {
    return ["With Types set, Fluent Bit's logfmt parser keeps every quoted value exactly as written, backslashes and all, and a key with no value becomes empty text, not true."];
  }
  if (parser.format !== "regex") return [];
  const { names } = translate(parser.regex!);
  const warnings: string[] = [];
  if (parser.decoder && !names.includes(parser.decoder.field)) {
    warnings.push(`${parser.decoder.replace ? "Decode_Field_As" : "Decode_Field"} names ${parser.decoder.field}, which the pattern does not have. It changes nothing.`);
  }
  if (parser.timeFormat && !names.includes(parser.timeKey)) {
    warnings.push(`Time_Format is set, but the pattern has no field called ${parser.timeKey}. Every record gets the time it arrived.`);
  }
  if (!parser.timeFormat && names.includes(parser.timeKey)) {
    warnings.push(`There is a field called ${parser.timeKey} but no Time_Format, so Fluent Bit keeps it as text and uses the time of arrival.`);
  }
  const unknown = Object.keys(parser.types).filter((t) => !names.includes(t));
  if (unknown.length) warnings.push(`Types mentions ${unknown.join(" and ")}, which the pattern does not have.`);
  return warnings;
}

/**
 * Whether a fit should count when looking for the pack that suits some lines best.
 * Almost any text reads as logfmt, with every word a key that has no value, so only real key=value lines count.
 */
export function countsForRanking(parser: Parser, fit: Fit): boolean {
  if (!fit.fits) return false;
  if (parser.format !== "logfmt") return true;
  const values = Object.values(fit.fields);
  return values.length > 0 && !values.includes(true);
}
