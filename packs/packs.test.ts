import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { splitLines } from "../core/check.ts";
import { makeFitter } from "../core/fit.ts";
import { readParsers } from "../core/readParser.ts";

const NOW = new Date("2026-12-28T06:00:00Z");
const ALLOWED_IP = /^(?:192\.0\.2|198\.51\.100|203\.0\.113)\.\d+$/;

for (const entry of readdirSync("packs", { withFileTypes: true }).filter((d) => d.isDirectory())) {
  const read = (file: string) => readFileSync(`packs/${entry.name}/${file}`, "utf8");
  const lines = splitLines(read("lines.log")).lines.map((l) => l.text);

  test(`${entry.name}: every line gives the expected fields`, () => {
    const parsers = readParsers(read("parser.conf"));
    assert.equal(parsers.length, 1, "a pack holds one parser");
    const got = lines.map(makeFitter(parsers[0]!, NOW));
    assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(read("expected.json")));
    assert.ok(got.some((r) => r.fits) && got.some((r) => !r.fits), "show lines that fit and at least one that does not");
  });

  test(`${entry.name}: holds nothing that looks private`, () => {
    const text = lines.join("\n");
    for (const ip of text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []) assert.match(ip, ALLOWED_IP, "use 192.0.2.x, 198.51.100.x or 203.0.113.x");
    for (const mail of text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) assert.match(mail, /@example\.(?:com|org|net)$/, "use an example.com address");
    assert.doesNotMatch(text, /\+\d{10,}|\b[6-9]\d{9}\b/, "looks like a phone number");
  });
}
