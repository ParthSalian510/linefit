import assert from "node:assert/strict";
import { test } from "node:test";
import { makeChecker, parserWarnings, splitLines } from "./check.ts";
import { readParsers } from "./readParser.ts";

const now = new Date("2026-12-28T06:00:00Z");

test("splits like Fluent Bit reads files, and keeps the real line numbers", () => {
  assert.deepEqual(splitLines("a\r\n\nb\n"), { lines: [{ n: 1, text: "a" }, { n: 3, text: "b" }], cut: false });
  const many = splitLines("x\n".repeat(10_050));
  assert.equal(many.lines.length, 10_000);
  assert.equal(many.cut, true);
});

test("each line that does not fit gets a reason", () => {
  const why = (parser: string, text: string) => {
    const r = makeChecker(readParsers(parser)[0]!, now)(text);
    return r.fits ? null : r.why;
  };
  assert.equal(why("^(?<a>\\d+)$", "12"), null);
  assert.match(why("^(?<a>\\d+)$", "x")!, /^Expected/);
  assert.match(why("^(?:(?<a>\\d+)|z)$", "z")!, /catches no field/);
  assert.match(why("^(?<a>\\d+)$|^(?<b>[a-z]+)$", "?")!, /either-or/);
  assert.match(why("[PARSER]\n Name j\n Format json", "x")!, /JSON/);
  assert.match(why("[PARSER]\n Name j\n Format json", '{"a":"\\u12"}')!, /broken/);
});

test("warns when the time field does not exist", () => {
  const warn = (body: string) => parserWarnings(readParsers(`[PARSER]\n Name a\n Format regex\n ${body}`)[0]!);
  assert.match(warn("Regex (?<when>.*)\n Time_Format %Y").join(), /no field called time/);
  assert.match(warn("Regex (?<time>.*)\n Time_Key time").join(), /no Time_Format/);
  assert.deepEqual(warn("Regex (?<time>.*)\n Time_Format %Y"), []);
  assert.match(warn("Regex (?<a>.*)\n Types b:integer").join(), /b/);
});
