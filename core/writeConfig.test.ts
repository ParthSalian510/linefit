import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readParsers } from "./readParser.ts";
import { toClassic, toYaml } from "./writeConfig.ts";

const FULL = "[PARSER]\n  Name web\n  Format regex\n  Regex ^(?<t>it's \"x\") # (?<n>.*)$\n  Time_Key t\n  Time_Format %b %d\n  Time_Keep On\n  Time_Offset -03:30\n  Skip_Empty_Values Off\n  Types n:integer";

test("a written parser reads back the same", () => {
  const texts = [FULL, "^(?<a>.*)$"];
  for (const root of ["packs", "truth/cases"])
    for (const d of readdirSync(root, { withFileTypes: true })) if (d.isDirectory()) texts.push(readFileSync(`${root}/${d.name}/parser.conf`, "utf8"));
  for (const text of texts) for (const p of readParsers(text)) assert.deepEqual(readParsers(toClassic(p)), [p]);
});

test("YAML quotes the values that need it", () => {
  assert.equal(toYaml(readParsers(FULL)[0]!), `parsers:
  - name: 'web'
    format: regex
    regex: '^(?<t>it''s "x") # (?<n>.*)$'
    time_key: 't'
    time_format: '%b %d'
    time_keep: on
    time_offset: '-0330'
    skip_empty_values: off
    types: 'n:integer'
`);
});

test("settings left at their default are not written", () => {
  assert.equal(toClassic(readParsers("^(?<a>.*)$")[0]!), "[PARSER]\n    Name               my_parser\n    Format             regex\n    Regex              ^(?<a>.*)$\n");
});

test("logfmt settings and decoders are written too", () => {
  const p = readParsers("[PARSER]\n  Name l\n  Format logfmt\n  Logfmt_No_Bare_Keys On\n  Decode_Field_As json body do_next")[0]!;
  assert.equal(toYaml(p), "parsers:\n  - name: 'l'\n    format: logfmt\n    logfmt_no_bare_keys: on\n    decode_field_as: 'json body do_next'\n");
  assert.deepEqual(readParsers(toClassic(p)), [p]);
});
