import assert from "node:assert/strict";
import { test } from "node:test";
import { translate } from "./translate.ts";
import { Refused } from "./types.ts";

const fields = (pattern: string, line: string) => {
  const found = translate(pattern).regex.exec(line);
  return found && { ...found.groups };
};
const refused = (pattern: string, message: RegExp) =>
  assert.throws(() => translate(pattern), (e: unknown) => e instanceof Refused && message.test(e.message));

test("keeps ordinary named fields, in order", () => {
  assert.deepEqual(translate("^(?<a>\\d+) (?<b>.*)$").names, ["a", "b"]);
  assert.deepEqual(fields("^(?<a>\\d+) (?<b>.*)$", "12 hello"), { a: "12", b: "hello" });
});

test("\\h is a hex digit in Ruby", () => {
  assert.deepEqual(fields("(?<id>\\h+)", "xyz 9fA0"), { id: "9fA0" });
  assert.deepEqual(fields("(?<id>[\\h-]+)", "zz ab-12"), { id: "ab-12" });
});

test("\\s and \\w only know plain English characters", () => {
  assert.equal(fields("^(?<a>\\S+)$", "a\u00a0b")?.a, "a\u00a0b");
  assert.equal(fields("(?<a>\\w+)", "é9")?.a, "9");
});

test("[[:alpha:]] and \\b know every alphabet", () => {
  assert.equal(fields("(?<a>[[:alpha:]]+)", "1é1")?.a, "é");
  assert.equal(fields("(?<a>\\bb)", "éb"), null);
});

test("dot matches a carriage return, only /m makes it match a new line", () => {
  assert.equal(fields("^(?<a>.*)$", "a\rb")?.a, "a\rb");
  assert.equal(fields("^(?<a>.*)$", "a\u2028b")?.a, "a\u2028b");
  assert.equal(fields("/^(?<a>.*)$/m", "a\nb")?.a, "a\nb");
});

test("reads /pattern/ and /pattern/i, and ignores spaces with x", () => {
  assert.equal(fields("/^(?<a>b)$/", "b")?.a, "b");
  assert.equal(fields("/^(?<a>b)$/i", "B")?.a, "B");
  assert.equal(fields("/^ (?<a>b) # note\\n $/x", "b")?.a, "b");
});

test("accepts escapes and brackets that JavaScript alone would refuse", () => {
  assert.equal(fields('^\\<(?<a>[^\\"\\>]+)\\>]$', "<x>]")?.a, "x");
  assert.equal(fields("^{(?<a>\\w{,3})}$", "{abc}")?.a, "abc");
  assert.equal(fields("(?<a>[\\w-.]+)", "a-b.c")?.a, "a-b.c");
});

test("refuses what it cannot promise", () => {
  refused("(\\d+)", /no named field/i);
  refused("(?<a>\\d)(?<a>\\d)", /twice/);
  refused("(?:(?<a>\\d),?)+", /repeat/);
  refused("(?<a>a++)", /repeat/i);
  refused("(?<a>(?>a))", /\(\?>/);
  refused("(?<a>a)\\k<a>", /\\k/);
  refused("(?<a>\\p{Alpha})", /\\p/);
  refused("(?<a>[a&&b])", /&&/);
  refused("(?<a>[a[b]])", /inside/);
  refused("(?<=a+)(?<b>c)", /look/i);
  refused("(?<my-field>a)", /my-field/);
  refused("(?<a>a", /./);
  refused("(?<a>[a-)", /./);
});
