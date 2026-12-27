/* Follows flb_parser_regex_do, flb_parser_json_do and flb_parser_typecast in Fluent Bit 5.2.2. */
import { readTime } from "./time.ts";
import { translate } from "./translate.ts";
import type { CastType, Fit, Moment, Parser, Value } from "./types.ts";

const NO_FIT: Fit = { fits: false, unsure: null };

/** Prepares a parser once, then answers for each line. Throws Refused when the pattern is not understood. */
export function makeFitter(parser: Parser, now = new Date()): (line: string) => Fit {
  return parser.format === "json" ? jsonFitter(parser, now) : regexFitter(parser, now);
}

/** Fluent Bit treats exactly zero as "no time found". */
const known = (seconds: number, nanos: number): Moment | null => (seconds === 0 && nanos === 0 ? null : { seconds, nanos });

/** Fluent Bit writes seconds as an unsigned 32-bit number, keeps the last two values for itself, and drops records outside that. */
const isLost = (time: Moment | null) => time !== null && (time.seconds < 0 || time.seconds >= 2 ** 32 - 2 || time.nanos >= 1e9);

function regexFitter(parser: Parser, now: Date): (line: string) => Fit {
  const { regex, names } = translate(parser.regex!);
  return (line) => {
    const groups = regex.exec(line)?.groups;
    if (!groups || names.every((n) => groups[n] === undefined)) return NO_FIT;
    const fields: [string, Value][] = [];
    let time: Moment | null = null;
    let badTime: string | null = null;
    for (const name of names) {
      const value = groups[name] ?? "";
      if (value === "" && parser.skipEmpty) continue;
      if (parser.timeFormat && name === parser.timeKey) {
        const t = readTime(value, parser.timeFormat, { offset: parser.timeOffset, now });
        if (!t.ok) {
          badTime = value;
          continue;
        }
        time = known(t.seconds, t.nanos);
        if (!parser.timeKeep) continue;
      }
      fields.push([name, cast(value, Object.hasOwn(parser.types, name) ? parser.types[name] : undefined)]);
    }
    return { fits: true, fields: Object.fromEntries(fields), time, badTime, lost: isLost(time) };
  };
}

function jsonFitter(parser: Parser, now: Date): (line: string) => Fit {
  return (line) => {
    let fields: Value;
    try {
      fields = readOneJson(line);
    } catch (e) {
      return e instanceof Unsure ? { fits: false, unsure: e.message } : NO_FIT;
    }
    if (fields === null || typeof fields !== "object" || Array.isArray(fields)) return NO_FIT;
    const raw = Object.hasOwn(fields, parser.timeKey) ? fields[parser.timeKey] : undefined;
    if (!parser.timeFormat || typeof raw !== "string") return { fits: true, fields, time: null, badTime: null, lost: false };
    const t = readTime(raw, parser.timeFormat, { offset: parser.timeOffset, now });
    if (t.ok && !parser.timeKeep) delete fields[parser.timeKey];
    const time = known(t.ok ? t.seconds : 0, t.nanos);
    return { fits: true, fields, time, badTime: t.ok ? null : raw, lost: isLost(time) };
  };
}

/** JSON.parse, but whole numbers too big for JavaScript stay exact. */
export function readJson(text: string): Value {
  const exact = (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value !== "number" || Number.isSafeInteger(value)) return value;
    if (!Number.isFinite(value)) throw new SyntaxError("The number is too big.");
    if (!/^-?\d+$/.test(context?.source ?? "")) return value;
    const n = BigInt(context!.source!);
    return n >= -(2n ** 63n) && n < 2n ** 64n ? n : value;
  };
  return JSON.parse(text, exact as (key: string, value: unknown) => unknown) as Value;
}

/** Fluent Bit reads one JSON value and ignores text after it, unless that text starts with another value. */
function readOneJson(line: string): Value {
  const start = line.search(/[^ \t\r\n]/);
  const end = jsonEnd(line, start);
  const value = readLoose(line.slice(start, end));
  if (depth(value) > MAX_DEPTH) throw new Unsure(`This line is nested more than ${MAX_DEPTH} levels deep, which Linefit has not checked.`);
  const next = line.slice(end).search(/[^ \t\r\n]/);
  if (next < 0) return value;
  let second = true;
  try {
    readLoose(line.slice(end + next, jsonEnd(line, end + next)));
  } catch {
    second = false;
  }
  if (second) throw new SyntaxError("Two values on one line.");
  return value;
}

class Unsure extends Error {}

/** Fluent Bit allows raw control characters in strings, and rewrites broken \u codes in ways not worth copying. */
function readLoose(text: string): Value {
  let broken = false;
  const repaired = text.replace(/"(?:[^"\\]|\\[^])*"/g, (string) => string
    .replace(/\\(?:u[0-9a-f]{4}|[^])/gi, (code) => {
      if (!/^\\u$/i.test(code)) return code;
      broken = true;
      return "?";
    })
    .replace(/[\0-\x1f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
  const value = readJson(repaired);
  if (broken || !isWellFormed(value)) throw new Unsure("This line has a broken \\u code. Fluent Bit may change the text around it.");
  return value;
}

const isWellFormed = (v: Value): boolean =>
  typeof v === "string" ? v.isWellFormed()
  : v !== null && typeof v === "object" ? Object.entries(v).every(([key, item]) => key.isWellFormed() && isWellFormed(item))
  : true;

/** The deepest nesting compared with real Fluent Bit. */
const MAX_DEPTH = 32;
const depth = (v: Value): number => (v !== null && typeof v === "object" ? 1 + Math.max(0, ...Object.values(v).map(depth)) : 0);

/** Finds where the JSON value that begins at `start` ends. The caller still has to parse it. */
function jsonEnd(text: string, start: number): number {
  const token = /"(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+-]?\d*)?|[[\]{}]|[^]/gy;
  token.lastIndex = start;
  let open = 0;
  for (let m = token.exec(text); m; m = token.exec(text)) {
    if (m[0] === "{" || m[0] === "[") open++;
    else if (m[0] === "}" || m[0] === "]") open--;
    if (open <= 0) return token.lastIndex;
  }
  return text.length;
}

const small = (n: bigint): number | bigint => (Number.isSafeInteger(Number(n)) ? Number(n) : n);
const clamp = (n: bigint, low: bigint, high: bigint) => (n < low ? low : n > high ? high : n);

function cast(text: string, type: CastType | undefined): Value {
  switch (type) {
    case "integer": {
      const digits = /^[ \t-\r]*([+-]?)(\d+)/.exec(text);
      if (!digits) return 0;
      const n = BigInt(digits[2]!);
      return small(clamp(digits[1] === "-" ? -n : n, -(2n ** 63n), 2n ** 63n - 1n));
    }
    case "hex": {
      const digits = /^[ \t-\r]*\+?(?:0x(?=[0-9a-f]))?([0-9a-f]+)/i.exec(text);
      return digits ? small(clamp(BigInt(`0x${digits[1]}`), 0n, 2n ** 64n - 1n)) : 0;
    }
    case "float":
      return Number(/^[ \t-\r]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i.exec(text)?.[1] ?? 0);
    case "bool":
      return /^true/i.test(text) ? true : /^false/i.test(text) ? false : text;
    default:
      return text;
  }
}
