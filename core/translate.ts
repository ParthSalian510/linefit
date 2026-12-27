/*
 * Fluent Bit matches with Onigmo, using Ruby's rules. This rewrites a Ruby pattern so that
 * JavaScript gives the same answer, and refuses anything where that is not certain.
 */
import { Refused } from "./types.ts";

export interface Translated {
  regex: RegExp;
  names: string[];
  flags: string;
  /** The pattern cut into whole parts, or null when it is an either-or at the top. */
  parts: Part[] | null;
}

/** One part of a pattern together with its repeat, such as \d+ or a whole ( ). */
export interface Part {
  js: string;
  source: string;
  /** The exact character this part stands for, when it is a plain one. */
  char: string | null;
  /** True when the line may leave this part out. */
  optional: boolean;
  /** Fields inside this part. */
  fields: string[];
  /** Set when the part is a group read exactly once, so that it can be opened up. */
  group: { open: string; field: string | null; parts: Part[] } | null;
}

const SPACE = " \\t-\\r";
const HEX = "0-9a-fA-F";
const WORD = "0-9A-Za-z_";
const ANY_WORD = "[\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}]";
/** What each shorthand means inside [ ]. */
const SETS: Record<string, string> = {
  d: "0-9", D: "\\0-\\/:-\\u{10FFFF}",
  s: SPACE, S: "\\0-\\x08\\x0e-\\x1f!-\\u{10FFFF}",
  w: WORD, W: "\\0-\\/:-@\\[-\\^`\\{-\\u{10FFFF}",
  h: HEX, H: "\\0-\\/:-@G-`g-\\u{10FFFF}",
};
const POSIX: Record<string, string> = {
  alpha: "\\p{Alphabetic}", digit: "\\p{Nd}", alnum: "\\p{Alphabetic}\\p{Nd}", space: "\\p{White_Space}",
  upper: "\\p{Uppercase}", lower: "\\p{Lowercase}", xdigit: HEX,
};
const CONTROLS: Record<string, string> = { t: "\\t", n: "\\n", r: "\\r", f: "\\f", v: "\\v", a: "\\x07", e: "\\x1b" };

const literal = (c: string) => (/[\\^$.*+?()[\]{}|\/-]/.test(c) ? `\\${c === "-" ? "x2d" : c}` : c);
const no = (what: string): never => {
  throw new Refused(`Linefit does not handle ${what} yet, so it will not guess.`);
};

/** Splits /pattern/flags the way Fluent Bit does. */
function unwrap(text: string): { source: string; flags: string } {
  const last = text.lastIndexOf("/");
  if (!text.startsWith("/") || last === 0) return { source: text, flags: "" };
  const flags = text.slice(last + 1);
  if (/[^mix]/.test(flags)) return no(`a pattern that starts with / and ends with "${flags}"`);
  return { source: text.slice(1, last), flags };
}

/** With `stretch`, lazy repeats take as much as they can. The same lines match, but the match reaches further. */
export function translate(text: string, stretch = false): Translated {
  const { source, flags } = unwrap(text);
  const chars = [...source];
  const names: string[] = [];
  const free = flags.includes("x");
  let i = 0;

  const rest = (n: number) => chars.slice(i, i + n).join("");

  /** Reads one escape. `set` is for shorthands such as \d, `char` for single characters. */
  function escape(inClass: boolean): { set: string } | { char: string } {
    const c = chars[i++];
    if (c === undefined) throw new Refused("The pattern ends with a single \\.");
    if (c in SETS) return { set: SETS[c]! };
    if (c in CONTROLS) return { char: CONTROLS[c]! };
    if (inClass && c === "b") return { char: "\\x08" };
    if (c === "x" || c === "u") {
      const hex = (c === "x" ? /^[0-9a-f]{2}/i : /^[0-9a-f]{4}/i).exec(rest(4))?.[0];
      if (!hex || (c === "x" && parseInt(hex, 16) > 127)) return no(`this \\${c} code`);
      i += hex.length;
      return { char: `\\u{${hex}}` };
    }
    if (/[0-9A-Za-z]/.test(c)) return no(`\\${c}`);
    return { char: literal(c) };
  }

  function charClass(): string {
    let out = "[";
    if (chars[i] === "^") { out += "^"; i++; }
    if (chars[i] === "]") return no("a [ ] set that starts with ]");
    let from: string | null = null; // the last single character, which could start a range
    for (;;) {
      const c = chars[i++];
      if (c === undefined) throw new Refused("A [ has no matching ].");
      if (c === "]") return `${out}]`;
      if (c === "&" && chars[i] === "&") return no("&& inside [ ]");
      if (c === "[") {
        const posix = /^:(\^?)([a-z]+):\]/.exec(rest(12));
        if (!posix) return no("a [ ] set inside another one");
        const set = POSIX[posix[2]!];
        if (!set || posix[1]) return no(`[${posix[0]}`);
        out += set;
        i += posix[0].length;
        from = null;
        continue;
      }
      if (c === "-" && from !== null && chars[i] !== "]" && chars[i] !== undefined) {
        const next = chars[i++]!;
        if (next === "[") return no("a [ ] set inside another one");
        const to = next === "\\" ? escape(true) : { char: literal(next) };
        if ("set" in to) return no("a range that ends in a shorthand");
        out += `-${to.char}`;
        from = null;
        continue;
      }
      const item = c === "\\" ? escape(true) : { char: literal(c) };
      if ("set" in item) { out += item.set; from = null; }
      else { out += item.char; from = item.char; }
    }
  }

  /** Reads what follows an item: *, +, ?, {n,m} and a lazy ?. */
  function repeat(): { text: string; many: boolean } {
    const c = chars[i];
    let text = "";
    let many = false;
    if (c === "*" || c === "+" || c === "?") {
      i++;
      text = c;
      many = c !== "?";
    } else if (c === "{") {
      const m = /^\{(\d*)(?:(,)(\d*))?\}/.exec(rest(16));
      if (!m || (!m[1] && !m[3])) return { text, many };
      if (m[1] && m[3] && Number(m[1]) > Number(m[3])) return no(`the repeat ${m[0]}`);
      i += m[0].length;
      text = `{${m[1] || 0}${m[2] ?? ""}${m[3] ?? ""}}`;
      many = m[2] ? m[3] !== "1" && m[3] !== "0" : Number(m[1]) > 1;
      if (chars[i] === "?" && !m[2]) return no(`${m[0]}?`);
    } else return { text, many };
    if (chars[i] === "?") { if (!stretch) text += "?"; i++; }
    if (/^(?:[*+?]|\{\d*,?\d*\})/.test(rest(16)) && rest(2) !== "{}" && rest(3) !== "{,}") return no("a repeat straight after another repeat");
    return { text, many };
  }

  function group(): { js: string; group: Part["group"] } {
    let field: string | null = null;
    let looks = false;
    let open = "(?:";
    let behind = false;
    if (chars[i] === "?") {
      const head = rest(200);
      const named = /^\?(?:<([^>=!][^>]*)>|'([^']*)')/.exec(head);
      if (named) {
        const name = named[1] ?? named[2] ?? "";
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
          throw new Refused(`The field name "${name}" must use only letters, digits and _, and not start with a digit.`);
        }
        if (names.includes(name)) throw new Refused(`The field "${name}" appears twice.`);
        names.push(name);
        field = name;
        open = `(?<${name}>`;
        i += [...named[0]].length;
      } else {
        const kind = /^\?(?:<=|<!|[:=!])/.exec(head)?.[0];
        if (!kind) return no(`(${head.slice(0, 2)}`);
        open = `(${kind}`;
        behind = kind.startsWith("?<");
        looks = kind !== "?:";
        i += kind.length;
      }
    }
    const start = i;
    const body = sequence(true);
    if (behind) {
      const inside = chars.slice(start, i - 1).join("").replace(/\\./gsu, "x").replace(/\[[^\]]*\]/g, "x");
      if (/[*+?{(|]/.test(inside)) return no("a look-behind of varying length");
    }
    return { js: `${open}${body.js})`, group: looks || !body.parts ? null : { open, field, parts: body.parts } };
  }

  function sequence(inGroup: boolean): { js: string; parts: Part[] | null } {
    let out = "";
    let choice = false;
    const parts: Part[] = [];
    const done = () => ({ js: out, parts: choice ? null : parts });
    while (i < chars.length) {
      const c = chars[i++]!;
      if (c === ")") {
        if (inGroup) return done();
        throw new Refused("A ) has no matching (.");
      }
      if (c === "|") { out += "|"; choice = true; continue; }
      if (free && /[ \t-\r]/.test(c)) continue;
      if (free && c === "#") {
        while (i < chars.length && chars[i] !== "\n") i++;
        continue;
      }
      const before = names.length;
      const start = i - 1;
      let item: string;
      let char: string | null = null;
      let opened: Part["group"] = null;
      if (c === "(") ({ js: item, group: opened } = group());
      else if (c === "[") item = charClass();
      else if (c === ".") item = flags.includes("m") ? "[^]" : "[^\\n]";
      else if (c === "^") item = "(?<![^\\n])";
      else if (c === "$") item = "(?![^\\n])";
      else if (c === "*" || c === "+" || c === "?") throw new Refused(`The ${c} has nothing before it to repeat.`);
      else if (c === "\\") {
        const next = chars[i];
        if (next === "A") { i++; item = "(?<![^])"; }
        else if (next === "z") { i++; item = "(?![^])"; }
        else if (next === "Z") { i++; item = "(?=\\n?(?![^]))"; }
        else if (next === "b") { i++; item = `(?:(?<=${ANY_WORD})(?!${ANY_WORD})|(?<!${ANY_WORD})(?=${ANY_WORD}))`; }
        else if (next === "B") { i++; item = `(?:(?<=${ANY_WORD})(?=${ANY_WORD})|(?<!${ANY_WORD})(?!${ANY_WORD}))`; }
        else {
          const e = escape(false);
          if (/[^0-9A-Za-z]/.test(next ?? "")) char = next!;
          item = "set" in e ? `[${e.set}]` : e.char;
        }
      } else {
        item = literal(c);
        char = c;
      }
      if (free && /[ \t-\r#]/.test(chars[i] ?? "") && /^[ \t-\r]*[*+?{]/.test(rest(50))) return no("a space before a repeat with /x");
      const r = repeat();
      if (r.many && names.length > before) {
        throw new Refused(`The field "${names[before]}" is inside a part that can repeat. Fluent Bit keeps only one of the values, so move the field outside.`);
      }
      out += item + r.text;
      parts.push({
        js: item + r.text, source: chars.slice(start, i).join(""), char: r.text ? null : char,
        optional: /^(?:[*?]|\{0)/.test(r.text),
        fields: names.slice(before), group: r.text ? null : opened,
      });
    }
    if (inGroup) throw new Refused("A ( has no matching ).");
    return done();
  }

  const { js: out, parts } = sequence(false);
  if (names.length === 0) throw new Refused("The pattern has no named field, such as (?<message>.*), so Fluent Bit has nothing to keep.");
  try {
    const jsFlags = flags.includes("i") ? "iu" : "u";
    return { regex: new RegExp(out, jsFlags), names, flags: jsFlags, parts };
  } catch {
    return no("this pattern");
  }
}
