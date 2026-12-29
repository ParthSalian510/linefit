/* Follows the scanners in flb_parser_logfmt.c, flb_parser_ltsv.c and flb_unescape_string_utf8 in Fluent Bit 5.2.2. */
import { Unsure } from "./types.ts";

/** One key and its text, exactly as it stood in the line. */
export interface Pair {
  key: string;
  /** The text of the value. For a quoted logfmt value, what is between the quotes, with its backslashes. */
  raw: string;
  /** logfmt only: a key with no = after it. */
  bare: boolean;
  /** logfmt only: the value was in quotes. */
  quoted: boolean;
  /** logfmt only: the quoted value has a backslash, so Fluent Bit unescapes it. */
  escaped: boolean;
}

/** Any character above a space except = and ". Bytes above 127 count too, so every non-ASCII character does. */
const logfmtWord = (c: string) => c > " " && c !== "=" && c !== '"';

/** Reads key=value pairs the way Fluent Bit's logfmt parser does. It skips what is not a key, and stops at a line break. */
export function scanLogfmt(line: string): Pair[] {
  const pairs: Pair[] = [];
  let c = 0;
  const end = line.length;
  while (c < end) {
    while (c < end && !logfmtWord(line[c]!)) c++;
    if (c === end) break;
    const keyStart = c;
    while (c < end && logfmtWord(line[c]!)) c++;
    const key = line.slice(keyStart, c);
    let raw = "";
    let bare = true;
    let quoted = false;
    let escaped = false;
    if (c < end && line[c] === "=") {
      bare = false;
      c++;
      if (c < end && line[c] === '"') {
        quoted = true;
        const start = ++c;
        while (c < end && line[c] !== '"') {
          if (line[c] === "\\") {
            escaped = true;
            c++;
            if (c === end) break;
          }
          c++;
        }
        raw = line.slice(start, c);
        if (c < end) c++;
      } else {
        const start = c;
        while (c < end && logfmtWord(line[c]!)) c++;
        raw = line.slice(start, c);
      }
    }
    pairs.push({ key, raw, bare, quoted, escaped });
    if (c === end) break;
    if (line[c] === "\r" || line[c] === "\n") break;
  }
  return pairs;
}

/** 0-9 A-Z a-z _ . - */
const ltsvLabel = (c: string) => /^[0-9A-Za-z_.-]$/.test(c);
/** Everything except NUL, tab, line breaks and 0x0E, which Fluent Bit's table leaves out too. */
const ltsvField = (c: string) => !"\0\t\n\r\x0e".includes(c);

/** Reads label:value fields split by tabs. Fluent Bit stops at the first label it cannot read and keeps what came before. */
export function scanLtsv(line: string): Pair[] {
  const pairs: Pair[] = [];
  let c = 0;
  const end = line.length;
  while (c < end) {
    const labelStart = c;
    while (c < end && ltsvLabel(line[c]!)) c++;
    const key = line.slice(labelStart, c);
    if (c === end || line[c] !== ":") break;
    const start = ++c;
    while (c < end && ltsvField(line[c]!)) c++;
    if (key !== "") pairs.push({ key, raw: line.slice(start, c), bare: false, quoted: false, escaped: false });
    if (c === end) break;
    if (line[c] === "\t") c++;
    if (c === end) break;
    if (line[c] === "\r" || line[c] === "\n") break;
  }
  return pairs;
}

const SIMPLE: Record<string, string> = { '"': '"', "'": "'", "\\": "\\", "/": "/", n: "\n", b: "\b", t: "\t", f: "\f", r: "\r", v: "\v", a: "\x07" };
const isHex = (c: string | undefined) => c !== undefined && /^[0-9a-fA-F]$/.test(c);
const REPLACEMENT = "\uFFFD";

/** Unescapes a quoted logfmt value. Throws Unsure where Fluent Bit would write a NUL or bytes that are not UTF-8. */
export function unescapeLogfmt(text: string): string {
  if (text.includes("\0")) throw new Unsure("This line has a NUL character in a quoted value, which Fluent Bit cuts short.");
  let out = "";
  let i = 0;
  const point = (n: number) => {
    if (n === 0) throw new Unsure("This line has an escape for NUL in a quoted value, which Fluent Bit cuts short.");
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) throw new Unsure("This line has an escape that Fluent Bit turns into bytes that are not UTF-8.");
    out += String.fromCodePoint(n);
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (ch !== "\\" || i + 1 === text.length) {
      out += ch;
      i++;
      continue;
    }
    const next = text[i + 1]!;
    i += 2;
    if (Object.hasOwn(SIMPLE, next)) out += SIMPLE[next];
    else if (next >= "0" && next <= "7") {
      let digits = next;
      while (digits.length < 3 && text[i]! >= "0" && text[i]! <= "7") digits += text[i++];
      point(parseInt(digits, 8));
    } else if (next === "x" || next === "U") {
      let digits = "";
      while (digits.length < (next === "x" ? 2 : 8) && isHex(text[i])) digits += text[i++];
      if (digits === "") out += next;
      else point(parseInt(digits, 16));
    } else if (next === "u") {
      let digits = "";
      while (digits.length < 4 && isHex(text[i])) digits += text[i++];
      if (digits === "") point(0);
      else if (digits.length < 4) out += REPLACEMENT;
      else {
        const high = parseInt(digits, 16);
        if (high >= 0xdc00 && high <= 0xdfff) out += REPLACEMENT;
        else if (high < 0xd800 || high > 0xdbff) point(high);
        // A high surrogate needs \u and at least one more character after it.
        else if (text[i] === "\\" && text[i + 1] === "u" && i + 2 < text.length) {
          i += 2;
          let low = "";
          while (low.length < 4 && isHex(text[i])) low += text[i++];
          const n = low.length === 4 ? parseInt(low, 16) : 0;
          if (n >= 0xdc00 && n <= 0xdfff) point(0x10000 + ((high - 0xd800) << 10) + (n - 0xdc00));
          else out += REPLACEMENT;
        } else out += REPLACEMENT;
      }
    } else out += next;
  }
  return out;
}
