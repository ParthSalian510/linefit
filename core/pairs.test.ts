import assert from "node:assert/strict";
import { test } from "node:test";
import { scanLogfmt, scanLtsv, unescapeLogfmt } from "./pairs.ts";
import { Unsure } from "./types.ts";

const keys = (line: string, scan = scanLogfmt) => scan(line).map((p) => [p.key, p.raw]);

test("logfmt: plain, quoted, empty and bare values", () => {
  assert.deepEqual(scanLogfmt('a=1 b="x y" c= d'), [
    { key: "a", raw: "1", bare: false, quoted: false, escaped: false },
    { key: "b", raw: "x y", bare: false, quoted: true, escaped: false },
    { key: "c", raw: "", bare: false, quoted: false, escaped: false },
    { key: "d", raw: "", bare: true, quoted: false, escaped: false },
  ]);
});

test("logfmt: what is not a key is skipped, the way Fluent Bit skips it", () => {
  assert.deepEqual(keys('  a=b=c "q" x="y"z'), [["a", "b"], ["c", ""], ["q", ""], ["x", "y"], ["z", ""]]);
  assert.deepEqual(keys("मुंबई=🙂 k=v"), [["मुंबई", "🙂"], ["k", "v"]]);
});

test("logfmt: a backslash keeps the next quote inside the value, and a missing end quote runs to the end", () => {
  const [p] = scanLogfmt('m="say \\"hi\\"" n=1');
  assert.deepEqual([p!.raw, p!.escaped], ['say \\"hi\\"', true]);
  assert.deepEqual(keys('m="open to the end'), [["m", "open to the end"]]);
  assert.deepEqual(keys('m="ends in \\'), [["m", "ends in \\"]]);
});

test("logfmt: a line break ends the record", () => {
  assert.deepEqual(keys("a=1\rb=2"), [["a", "1"]]);
});

test("ltsv: fields split by tabs, and reading stops at a label it cannot read", () => {
  assert.deepEqual(keys("host:web01\treq:GET / HTTP/1.1\tstatus:200", scanLtsv), [["host", "web01"], ["req", "GET / HTTP/1.1"], ["status", "200"]]);
  assert.deepEqual(keys("a:1\tb c:2\td:3", scanLtsv), [["a", "1"]]);
  assert.deepEqual(keys("a:\t:x\tb:2", scanLtsv), [["a", ""], ["b", "2"]]);
  assert.deepEqual(keys("plain text", scanLtsv), []);
  assert.deepEqual(keys("a:1\x0eb:2", scanLtsv), [["a", "1"]]);
});

test("unescapes the way flb_unescape_string_utf8 does", () => {
  assert.equal(unescapeLogfmt('say \\"hi\\" \\\\ \\/ \\n\\t'), 'say "hi" \\ / \n\t');
  assert.equal(unescapeLogfmt("\\u0928\\ud83d\\ude42"), "न🙂");
  assert.equal(unescapeLogfmt("\\101\\x41\\x\\U0001F642\\q\\é"), "AAx🙂qé");
  assert.equal(unescapeLogfmt("\\u12 \\udc00 \\ud83d!"), "\uFFFD \uFFFD \uFFFD!");
  assert.equal(unescapeLogfmt("end\\"), "end\\");
  for (const bad of ["\\0", "\\x00", "\\u0000", "\\uzz", "\\U110000", "\\UD800", "a\0b"]) assert.throws(() => unescapeLogfmt(bad), Unsure, bad);
});
