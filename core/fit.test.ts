import assert from "node:assert/strict";
import { test } from "node:test";
import { makeFitter } from "./fit.ts";
import { readParsers } from "./readParser.ts";

const now = new Date("2026-12-28T06:00:00Z");
const fitter = (body: string) => makeFitter(readParsers(`[PARSER]\n  Name t\n${body}`)[0]!, now);
const regex = (r: string, more = "") => fitter(`  Format regex\n  Regex ${r}\n${more}`);

test("a line that does not fit", () => {
  assert.deepEqual(regex("^(?<a>\\d+)$")("x"), { fits: false, unsure: null });
});

test("the time field is taken out unless Time_Keep is on", () => {
  const rule = "^(?<time>[^ ]+) (?<m>.*)$";
  const time = { seconds: Date.UTC(2026, 11, 27) / 1000, nanos: 0 };
  assert.deepEqual(regex(rule, "  Time_Format %Y-%m-%d")("2026-12-27 hi"), { fits: true, fields: { m: "hi" }, time, badTime: null, lost: false });
  assert.deepEqual(regex(rule, "  Time_Format %Y-%m-%d\n  Time_Keep On")("2026-12-27 hi"), {
    fits: true, fields: { time: "2026-12-27", m: "hi" }, time, badTime: null, lost: false });
});

test("a time that does not match its format is dropped and reported", () => {
  assert.deepEqual(regex("^(?<time>[^ ]+) (?<m>.*)$", "  Time_Format %Y-%m-%d\n  Time_Keep On")("27/12 hi"), {
    fits: true, fields: { m: "hi" }, time: null, badTime: "27/12", lost: false });
});

test("empty and missing fields are left out, unless Skip_Empty_Values is off", () => {
  const rule = "^(?<a>\\w*) ?(?<b>x)?$";
  assert.deepEqual(regex(rule)("q"), { fits: true, fields: { a: "q" }, time: null, badTime: null, lost: false });
  assert.deepEqual(regex(rule, "  Skip_Empty_Values Off")("q"), { fits: true, fields: { a: "q", b: "" }, time: null, badTime: null, lost: false });
});

test("other alphabets and emoji survive", () => {
  const r = regex("^(?<a>[^ ]+) (?<b>.)(?<c>.*)$")("मुंबई 🙂ok");
  assert.deepEqual(r.fits && r.fields, { a: "मुंबई", b: "🙂", c: "ok" });
});

test("Types changes values the way C does", () => {
  const f = regex("^(?<i>\\S+) (?<f>\\S+) (?<h>\\S+) (?<b>\\S+)$", "  Types i:integer f:float h:hex b:bool");
  const get = (line: string) => { const r = f(line); return r.fits && r.fields; };
  assert.deepEqual(get("200 1.5 ff true"), { i: 200, f: 1.5, h: 255, b: true });
  assert.deepEqual(get("12ms - 0x1F FALSE"), { i: 12, f: 0, h: 31, b: false });
  assert.deepEqual(get("- 2e3 zz maybe"), { i: 0, f: 2000, h: 0, b: "maybe" });
  assert.deepEqual(get("9007199254740993 0 0 truest"), { i: 9007199254740993n, f: 0, h: 0, b: true });
});

test("JSON must be one object", () => {
  const f = fitter("  Format json\n  Time_Key time\n  Time_Format %Y-%m-%dT%H:%M:%S.%L");
  assert.deepEqual(f('{"log":"a\\n","n":1,"time":"2026-12-27T10:00:00.25Z"}'), {
    fits: true, fields: { log: "a\n", n: 1 }, time: { seconds: Date.UTC(2026, 11, 27, 10) / 1000, nanos: 250000000 }, badTime: null, lost: false });
  assert.deepEqual(f('{"time":"soon"}'), { fits: true, fields: { time: "soon" }, time: null, badTime: "soon", lost: false });
  for (const line of ["[1]", "5", "plain", '{"a":1'] ) assert.equal(f(line).fits, false, line);
});

test("text after a JSON object is ignored, a second value is not", () => {
  const f = fitter("  Format json");
  for (const line of ['{"a":1} tail', '{"a":1}}', '{"a":1}:1}', ' {"a":1} ', '{"a":1} 01']) assert.deepEqual(f(line).fits && f(line), {
    fits: true, fields: { a: 1 }, time: null, badTime: null, lost: false }, line);
  for (const line of ['{"a":1}{"b":2}', '{"a":1} 5', '{"a":1} true', '{"a":1e999}']) assert.equal(f(line).fits, false, line);
});

test("records from before 1970 are lost, later ones are fine", () => {
  const f = regex("^(?<time>.*)$", "  Time_Format %Y-%m-%d %H:%M:%S");
  const lost = (line: string) => { const r = f(line); return r.fits && r.lost; };
  assert.equal(lost("1969-12-31 23:59:59"), true);
  assert.equal(lost("2038-01-19 03:14:08"), false);
  assert.equal(lost("9999-12-31 00:00:00"), true);
});

test("raw tabs in JSON are kept, broken \\u codes are not guessed", () => {
  const f = fitter("  Format json");
  const r = f('{"a":"x\ty"}');
  assert.deepEqual(r.fits && r.fields, { a: "x\ty" });
  for (const line of ['{"a":"\\u12"}', '{"a":"\\ud83d"}']) assert.match(f(line).fits === false && (f(line) as { unsure: string }).unsure || "", /broken/, line);
  assert.deepEqual(f('{"a":"\\u12"'), { fits: false, unsure: null });
});

test("JSON nested deeper than we have checked is not guessed", () => {
  const f = fitter("  Format json");
  const nested = (n: number) => f(`{"a":${"[".repeat(n)}${"]".repeat(n)}}`);
  assert.equal(nested(31).fits, true);
  assert.match((nested(32) as { unsure: string }).unsure, /32 levels/);
});
