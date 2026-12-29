/* Follows flb_parser_regex_do, flb_parser_json_do, flb_parser_logfmt_do, flb_parser_ltsv_do, flb_parser_decoder_do and flb_parser_typecast in Fluent Bit 5.2.2. */
import { scanLogfmt, scanLtsv, unescapeLogfmt, type Pair } from "./pairs.ts";
import { readTime } from "./time.ts";
import { translate } from "./translate.ts";
import { Unsure, type CastType, type Decoder, type Fit, type Moment, type Parser, type Value } from "./types.ts";

const NO_FIT: Fit = { fits: false, unsure: null };

/** Prepares a parser once, then answers for each line. Throws Refused when the pattern is not understood. */
export function makeFitter(parser: Parser, now = new Date()): (line: string) => Fit {
  const fit = parser.format === "json" ? jsonFitter(parser, now)
    : parser.format === "logfmt" ? pairsFitter(parser, now, scanLogfmt)
    : parser.format === "ltsv" ? pairsFitter(parser, now, scanLtsv)
    : regexFitter(parser, now);
  return (line) => {
    try {
      return fit(line);
    } catch (e) {
      if (e instanceof Unsure) return { fits: false, unsure: e.message };
      throw e;
    }
  };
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
      fields.push([name, cast(value, typeOf(parser, name))]);
    }
    return { fits: true, fields: decode(parser.decoder, Object.fromEntries(fields)), time, badTime, lost: isLost(time) };
  };
}

const typeOf = (parser: Parser, name: string) => (Object.hasOwn(parser.types, name) ? parser.types[name] : undefined);

/** logfmt and ltsv. Unlike regex and json, a time that does not match Time_Format makes Fluent Bit drop the whole line. */
function pairsFitter(parser: Parser, now: Date, scan: (line: string) => Pair[]): (line: string) => Fit {
  const typed = Object.keys(parser.types).length > 0;
  const what = parser.format === "logfmt" ? "key=value pair" : "label:value field";
  return (line) => {
    const pairs = scan(line);
    const bare = parser.noBareKeys && parser.format === "logfmt" ? pairs.find((p) => p.bare) : undefined;
    if (bare) return { fits: false, unsure: null, why: `\`${bare.key}\` has no value, and Logfmt_No_Bare_Keys is On.` };
    const isTime = (p: Pair) => parser.timeFormat !== null && p.key === parser.timeKey && p.raw !== "";
    const kept = pairs.filter((p) => !isTime(p) || parser.timeKeep);
    if (kept.length === 0) {
      if (pairs.length === 0) return { fits: false, unsure: null, why: `Found no ${what}.` };
      const spaced = parser.format === "ltsv" && /\s[\w.-]+:/.test(pairs[0]!.raw) ? " The fields look split by spaces, but LTSV needs tabs." : "";
      return { fits: false, unsure: null, why: `The only field is the time, so the record would be empty and Fluent Bit rejects the line.${spaced}` };
    }
    const times = pairs.filter(isTime);
    if (times.length > 1) throw new Unsure(`The time field ${parser.timeKey} appears twice in this line, which Linefit has not checked.`);
    let time: Moment | null = null;
    if (times[0]) {
      const t = readTime(times[0].raw, parser.timeFormat!, { offset: parser.timeOffset, now });
      if (!t.ok) return { fits: false, unsure: null, why: `The time \`${times[0].raw}\` does not match Time_Format. For ${parser.format}, Fluent Bit then drops the whole line.` };
      time = known(t.seconds, t.nanos);
    }
    const odd = typed ? kept.find((p) => p.bare && (typeOf(parser, p.key) ?? "string") !== "string") : undefined;
    if (odd) throw new Unsure(`Types changes ${odd.key}, but it has no value here, which Linefit has not checked.`);
    const value = (p: Pair): Value => (typed ? cast(p.raw, typeOf(parser, p.key))
      : p.raw === "" ? (p.quoted || parser.format === "ltsv" ? "" : true)
      : p.escaped ? unescapeLogfmt(p.raw) : p.raw);
    const fields = decode(parser.decoder, Object.fromEntries(kept.map((p) => [p.key, value(p)])));
    return { fits: true, fields, time, badTime: null, lost: isLost(time) };
  };
}

/** Decode_Field and Decode_Field_As with the json decoder. A field that holds no JSON object is left as it was. */
function decode(decoder: Decoder | null, fields: Record<string, Value>): Record<string, Value> {
  if (!decoder || !Object.hasOwn(fields, decoder.field)) return fields;
  const text = fields[decoder.field];
  if (typeof text !== "string") return fields;
  const start = text.replace(/^ +/, "");
  if (!start.startsWith("{") && !start.startsWith("[")) return fields;
  let inner: Value;
  try {
    inner = readOneJson(start);
  } catch (e) {
    if (e instanceof Unsure) throw e;
    return fields;
  }
  if (inner === null || typeof inner !== "object" || Array.isArray(inner)) return fields;
  let result: Record<string, Value>;
  if (decoder.replace) result = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, k === decoder.field ? inner : v]));
  else {
    const twice = Object.keys(inner).find((k) => Object.hasOwn(fields, k));
    if (twice !== undefined) throw new Unsure(`The JSON inside ${decoder.field} has the key ${twice}, which the record has already. Fluent Bit then keeps both, which Linefit has not checked.`);
    result = Object.fromEntries([...Object.entries(fields), ...Object.entries(inner)]);
  }
  if (depth(result) > MAX_DEPTH) throw new Unsure(`With the decoded JSON, this record is nested more than ${MAX_DEPTH} levels deep, which Linefit has not checked.`);
  return result;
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
    fields = decode(parser.decoder, fields);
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

/** Fluent Bit allows raw control characters in strings, and rewrites broken \u codes in ways not worth copying. */
function readLoose(text: string): Value {
  let broken = false;
  const repaired = text.replace(/"(?:[^"\\]|\\[^])*"/g, (string) => string
    .replace(/\\(?:u[0-9a-f]{4}|[^])/gi, (code) => {
      // A backslash before a raw control character is not an escape, so the JSON is broken.
      if (/^\\[\0-\x1f]$/.test(code)) throw new SyntaxError("A backslash before a control character.");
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
