/*
 * Follows Fluent Bit 5.2.2: src/flb_strptime.c and flb_parser_time_lookup in src/flb_parser.c.
 * Odd-looking rules here are odd in Fluent Bit too. The truth test compares both.
 */
import { Refused, type Moment } from "./types.ts";

const CODES = "aAbBdDeFhHIjklmMnpRSstTyYz%";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const US_ZONES = ["EST", "CST", "MST", "PST", "EDT", "CDT", "MDT", "PDT"];
const SHORTHAND: Record<string, string> = { D: "%m/%d/%y", F: "%Y-%m-%d", R: "%H:%M", T: "%H:%M:%S" };
const isSpace = (c: string | undefined) => c !== undefined && " \t\n\v\f\r".includes(c) && c !== "";
const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";

export type ReadTime = ({ ok: true } & Moment) | { ok: false; nanos: number };

export function checkTimeFormat(format: string): void {
  let fractions = 0;
  for (let i = 0; i < format.length; i++) {
    if (format[i] !== "%") continue;
    const code = format[++i];
    if (code === "L") fractions++;
    else if (code === undefined || !CODES.includes(code)) throw new Refused(`Linefit does not handle %${code ?? ""} in Time_Format yet.`);
  }
  if (fractions > 1) throw new Refused("Time_Format can use %L only once.");
}

/** Reads Time_Offset, such as +0530 or +05:30. */
export function readOffset(text: string): number {
  if (text === "Z") return 0;
  const m = /^([+-])(\d\d):?([0-5]\d)$/.exec(text);
  if (!m || Number(m[2]) > 59) throw new Refused(`Time_Offset must look like +0530, not "${text}".`);
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60);
}

export function readTime(text: string, format: string, opts: { offset: number; now: Date }): ReadTime {
  const parts: Parts = { year: 1900, month: 0, day: 0, hour: 0, minute: 0, second: 0, offset: 0 };
  if (!/%[Yys]/.test(format)) {
    // Fluent Bit puts the current year in front. Its buffer is too small for 58 to 63 bytes.
    const bytes = new TextEncoder().encode(text).length;
    if (bytes >= 58 && bytes <= 63) return { ok: false, nanos: 0 };
    parts.month = opts.now.getUTCMonth();
    parts.day = opts.now.getUTCDate();
    text = `${opts.now.getUTCFullYear()} ${text}`;
    format = `%Y ${format}`;
  }

  const split = format.indexOf("%L");
  let pos = walk(text, 0, split < 0 ? format : format.slice(0, split), parts);
  if (pos === null) return { ok: false, nanos: 0 };

  let nanos = 0;
  if (split >= 0) {
    const digits = /^\d+(?:[eE][+-]?\d+)?/.exec(text.slice(pos, pos + 9));
    if (!digits) return { ok: false, nanos: 0 };
    nanos = Math.trunc(Number(`0.${digits[0]}`) * 1e9);
    pos = walk(text, pos + digits[0].length, format.slice(split + 2), parts);
    if (pos === null) return { ok: false, nanos };
  }

  if (!/%z|%SZ|%S\.%LZ/.test(format)) parts.offset = opts.offset;
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second);
  return { ok: true, seconds: date.getTime() / 1000 - parts.offset, nanos };
}

interface Parts { year: number; month: number; day: number; hour: number; minute: number; second: number; offset: number }

/** Reads `text` from `pos` by `format`. Returns where it stopped, or null when it does not match. */
function walk(text: string, pos: number, format: string, t: Parts, inner = false): number | null {
  if (!inner) t.offset = 0;
  let yearDay: number | null = null;
  let hasMonth = false;
  let hasDay = false;

  const number = (low: number, high: number): number | null => {
    if (!isDigit(text[pos])) return null;
    let value = 0;
    let room = high;
    do {
      value = value * 10 + Number(text[pos++]);
      room = Math.trunc(room / 10);
    } while (value * 10 <= high && room > 0 && isDigit(text[pos]));
    return value < low || value > high ? null : value;
  };
  const word = (names: string[]): number | null => {
    for (const [i, name] of names.entries()) {
      for (const form of [name, name.slice(0, 3)]) {
        if (text.slice(pos, pos + form.length).toLowerCase() === form.toLowerCase()) {
          pos += form.length;
          return i;
        }
      }
    }
    return null;
  };

  for (let f = 0; f < format.length; f++) {
    if (isSpace(format[f])) {
      while (isSpace(text[pos])) pos++;
      continue;
    }
    if (pos >= text.length) return null;
    let code = format[f]!;
    if (code !== "%" || format[f + 1] === "%") {
      if (code === "%") f++;
      if (text[pos++] !== code) return null;
      continue;
    }
    code = format[++f]!;
    let n: number | null = 0;
    switch (code) {
      case "D": case "F": case "R": case "T": {
        const end = walk(text, pos, SHORTHAND[code]!, t, true);
        if (end === null) return null;
        pos = end;
        if (code === "D" || code === "F") hasMonth = hasDay = true;
        break;
      }
      case "a": case "A": n = word(DAYS); break;
      case "b": case "B": case "h": if ((n = word(MONTHS)) !== null) { t.month = n; hasMonth = true; } break;
      case "e": case "d":
        if (code === "e" && isSpace(text[pos])) pos++;
        if ((n = number(1, 31)) !== null) { t.day = n; hasDay = true; }
        break;
      case "m": if ((n = number(1, 12)) !== null) { t.month = n - 1; hasMonth = true; } break;
      case "H": case "k": if ((n = number(0, 23)) !== null) t.hour = n; break;
      case "I": case "l": if ((n = number(1, 12)) !== null) t.hour = n; break;
      case "M": if ((n = number(0, 59)) !== null) t.minute = n; break;
      case "S": if ((n = number(0, 60)) !== null) t.second = n; break;
      case "j": if ((n = number(1, 366)) !== null) yearDay = n; break;
      case "Y": if ((n = number(0, 9999)) !== null) t.year = n; break;
      case "y": if ((n = number(0, 99)) !== null) t.year = n + (n <= 68 ? 2000 : 1900); break;
      case "p": {
        const half = text.slice(pos, pos + 2).toLowerCase();
        if ((half !== "am" && half !== "pm") || t.hour > 12) return null;
        if (half === "am" && t.hour === 12) t.hour = 0;
        if (half === "pm" && t.hour < 12) t.hour += 12;
        pos += 2;
        break;
      }
      case "s": {
        const digits = /^\d+/.exec(text.slice(pos))?.[0];
        // The largest moment glibc can turn into a date. JavaScript stops earlier, but both are far past 2038.
        if (!digits || BigInt(digits) > 67767976233532799n) return null;
        const date = new Date(Math.min(Number(digits), 8e12) * 1000);
        pos += digits.length;
        Object.assign(t, { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate(),
          hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(), offset: 0 });
        hasMonth = hasDay = true;
        break;
      }
      case "n": case "t": while (isSpace(text[pos])) pos++; break;
      case "z": {
        while (isSpace(text[pos])) pos++;
        const rest = text.slice(pos);
        const plain = /^(?:GMT|UTC|UT|Z)/.exec(rest);
        const us = US_ZONES.indexOf(rest.slice(0, 3).toUpperCase());
        const signed = /^([+-])(\d\d):?(?:(\d)(\d)?)?/.exec(rest);
        if (plain) { t.offset = 0; pos += plain[0].length; }
        else if (us >= 0) { t.offset = (us < 4 ? -5 - us : -4 - (us - 4)) * 3600; pos += 3; }
        else if (signed && !(signed[3] && !signed[4])) {
          t.offset = (signed[1] === "-" ? -1 : 1) * (Number(signed[2]) * 3600 + Number((signed[3] ?? "") + (signed[4] ?? "")) * 60);
          pos += signed[0].length;
        } else return null;
        break;
      }
      default: return null;
    }
    if (n === null) return null;
  }

  if (yearDay !== null) {
    const date = new Date(0);
    date.setUTCFullYear(t.year, 0, yearDay);
    // Day 366 of a short year runs into the next one.
    if (!hasMonth) t.month = date.getUTCFullYear() > t.year ? 12 : date.getUTCMonth();
    if (!hasDay) t.day = date.getUTCDate();
  }
  return pos;
}
