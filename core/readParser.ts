import { checkTimeFormat, readOffset } from "./time.ts";
import { Refused, type CastType, type Decoder, type Format, type Parser } from "./types.ts";

const KNOWN = ["name", "format", "regex", "time_key", "time_format", "time_keep", "time_offset", "time_strict", "types", "skip_empty_values",
  "logfmt_no_bare_keys", "decode_field", "decode_field_as"];
const FORMATS: readonly string[] = ["regex", "json", "logfmt", "ltsv"];
const DECODERS = ["json", "escaped", "escaped_utf8", "mysql_quoted"];
const CASTS: readonly string[] = ["integer", "float", "bool", "hex", "string"];

/** Reads `[PARSER]` blocks, or a single bare pattern. */
export function readParsers(text: string): Parser[] {
  const lines = text.split(/\r?\n/);
  if (!lines.some((l) => /^\s*\[[A-Z_]+\]\s*$/i.test(l))) {
    const bare = lines.map((l) => l.trim()).filter(Boolean);
    if (bare.length === 0) throw new Refused("Paste a pattern or a [PARSER] block.");
    if (bare.length > 1) throw new Refused("Paste one pattern on a single line, or a whole [PARSER] block.");
    return [build(new Map([["name", "my_parser"], ["format", "regex"], ["regex", bare[0]!]]))];
  }

  const blocks: Map<string, string>[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const section = /^\[([A-Z_]+)\]$/i.exec(line);
    if (section) {
      if (section[1]!.toUpperCase() !== "PARSER") throw new Refused(`Linefit reads [PARSER] blocks only, not [${section[1]}].`);
      blocks.push(new Map());
      continue;
    }
    const block = blocks.at(-1);
    if (!block) throw new Refused(`"${line}" comes before the first [PARSER].`);
    const [, key, value] = /^(\S+)\s*(.*)$/.exec(line)!;
    const known = key!.toLowerCase();
    if (!KNOWN.includes(known)) throw new Refused(`Linefit does not handle ${key} yet.`);
    if (block.has(known)) throw new Refused(`${key} appears twice in one [PARSER] block.`);
    if (!value) throw new Refused(`${key} has no value.`);
    block.set(known, value);
  }
  return blocks.map(build);
}

function build(keys: Map<string, string>): Parser {
  const name = keys.get("name");
  if (!name) throw new Refused("The [PARSER] block needs a Name.");
  const format = keys.get("format");
  if (!format) throw new Refused(`${name} needs a Format, for example "Format regex".`);
  if (!FORMATS.includes(format)) throw new Refused(`Linefit does not handle Format ${format} yet, only regex, json, logfmt and ltsv.`);
  const regex = keys.get("regex") ?? null;
  if (format === "regex" && !regex) throw new Refused(`${name} needs a Regex.`);
  for (const value of keys.values()) {
    if (value.includes("${")) throw new Refused("Fluent Bit replaces ${...} with an environment variable, which Linefit cannot see.");
  }
  if (!yes(keys, "time_strict", true)) throw new Refused("Linefit does not handle Time_Strict Off yet.");

  const timeFormat = keys.get("time_format") ?? null;
  if (timeFormat) checkTimeFormat(timeFormat);
  const offset = keys.get("time_offset");
  return {
    name, format: format as Format, regex, timeFormat,
    timeKey: keys.get("time_key") ?? "time",
    timeKeep: yes(keys, "time_keep", false),
    timeOffset: offset ? readOffset(offset) : 0,
    skipEmpty: yes(keys, "skip_empty_values", true),
    types: readTypes(keys.get("types")),
    noBareKeys: yes(keys, "logfmt_no_bare_keys", false),
    decoder: readDecoder(keys),
  };
}

/** Decode_Field json log adds the keys of the JSON inside `log` to the record. Decode_Field_As json log puts the object in place of the text. */
function readDecoder(keys: Map<string, string>): Decoder | null {
  const plain = keys.get("decode_field");
  const as = keys.get("decode_field_as");
  if (plain !== undefined && as !== undefined) throw new Refused("Linefit handles one Decode_Field or Decode_Field_As line per parser, not both yet.");
  const text = plain ?? as;
  if (text === undefined) return null;
  const shown = plain !== undefined ? "Decode_Field" : "Decode_Field_As";
  const parts = text.split(" ");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => p === "" || /\s/.test(p))) {
    throw new Refused(`Write ${shown} as a decoder and a field with one space between, such as "${shown} json log".`);
  }
  const [decoder, field, action] = parts as [string, string, string | undefined];
  if (!DECODERS.includes(decoder.toLowerCase())) throw new Refused(`Fluent Bit has no decoder called ${decoder}. It knows ${DECODERS.join(", ")}.`);
  if (decoder.toLowerCase() !== "json") throw new Refused(`Linefit handles the json decoder only, not ${decoder} yet.`);
  return { replace: as !== undefined, field, action: action ?? null };
}

function yes(keys: Map<string, string>, key: string, otherwise: boolean): boolean {
  const value = keys.get(key);
  if (value === undefined) return otherwise;
  if (/^(on|true|yes)$/i.test(value)) return true;
  if (/^(off|false|no)$/i.test(value)) return false;
  const shown = key.replace(/(^|_)[a-z]/g, (c) => c.toUpperCase());
  throw new Refused(`${shown} must be On or Off, not "${value}".`);
}

function readTypes(text = ""): Record<string, CastType> {
  const types: Record<string, CastType> = Object.create(null);
  for (const part of text.split(/\s+/).filter(Boolean)) {
    const at = part.indexOf(":");
    const type = part.slice(at + 1).toLowerCase();
    if (at < 1 || !CASTS.includes(type)) throw new Refused(`Types has "${part}". Write field:type, where type is ${CASTS.join(", ")}.`);
    types[part.slice(0, at)] ??= type as CastType;
  }
  return { ...types };
}
