import assert from "node:assert/strict";
import { test } from "node:test";
import { readParsers } from "./readParser.ts";
import { Refused } from "./types.ts";

test("a bare pattern becomes a parser", () => {
  const [p] = readParsers("  ^(?<a>.*)$\n");
  assert.equal(p?.regex, "^(?<a>.*)$");
  assert.equal(p?.timeFormat, null);
});

test("reads a block with comments, any letter case and defaults", () => {
  const [p] = readParsers(`
[PARSER]
    # a note
    name   web
    Format regex
    Regex  ^(?<time>[^ ]*) # (?<code>.*)$
    TIME_KEY time
    Time_Format %Y
    Time_Offset +0530
    Types  code:integer other:Bool
`);
  assert.deepEqual(p, {
    name: "web", format: "regex", regex: "^(?<time>[^ ]*) # (?<code>.*)$", timeKey: "time", timeFormat: "%Y",
    timeKeep: false, timeOffset: 19800, skipEmpty: true, types: { code: "integer", other: "bool" },
    noBareKeys: false, decoder: null,
  });
});

test("reads logfmt, ltsv and json decoders", () => {
  const [l] = readParsers("[PARSER]\n  Name l\n  Format logfmt\n  Logfmt_No_Bare_Keys On\n  Decode_Field json body");
  assert.equal(l?.format, "logfmt");
  assert.equal(l?.noBareKeys, true);
  assert.deepEqual(l?.decoder, { replace: false, field: "body", action: null });
  const [t] = readParsers("[PARSER]\n  Name t\n  Format ltsv\n  Decode_Field_As JSON log try_next");
  assert.equal(t?.format, "ltsv");
  assert.deepEqual(t?.decoder, { replace: true, field: "log", action: "try_next" });
});

test("reads several blocks", () => {
  const list = readParsers("[PARSER]\n  Name a\n  Format json\n[PARSER]\n  Name b\n  Format json\n  Time_Keep On");
  assert.deepEqual(list.map((p) => [p.name, p.timeKeep]), [["a", false], ["b", true]]);
});

const bad = (text: string, message: RegExp) =>
  assert.throws(() => readParsers(text), (e: unknown) => e instanceof Refused && message.test(e.message));

test("says plainly what is missing or not supported", () => {
  bad("", /paste/i);
  bad("[PARSER]\n  Format json", /Name/);
  bad("[PARSER]\n  Name a", /Format/);
  bad("[PARSER]\n  Name a\n  Format regex", /Regex/);
  bad("[PARSER]\n  Name a\n  Format csv", /csv/);
  bad("[PARSER]\n  Name a\n  Format json\n  Decode_Field_As escaped log", /json decoder only/);
  bad("[PARSER]\n  Name a\n  Format json\n  Decode_Field_As yaml log", /no decoder called yaml/);
  bad("[PARSER]\n  Name a\n  Format json\n  Decode_Field_As json", /one space/);
  bad("[PARSER]\n  Name a\n  Format json\n  Decode_Field json a\n  Decode_Field_As json b", /not both/);
  bad("[PARSER]\n  Name a\n  Format logfmt\n  Logfmt_No_Bare_Keys maybe", /Logfmt_No_Bare_Keys/);
  bad("[PARSER]\n  Name a\n  Format json\n  Time_Strict Off", /Time_Strict/);
  bad("[PARSER]\n  Name a\n  Format json\n  Time_Keep maybe", /Time_Keep/);
  bad("[PARSER]\n  Name a\n  Name b\n  Format json", /twice/);
  bad("[PARSER]\n  Name a\n  Format regex\n  Regex (?<a>${HOME})", /\$\{/);
  bad("[MULTILINE_PARSER]\n  name a", /MULTILINE_PARSER/);
});
