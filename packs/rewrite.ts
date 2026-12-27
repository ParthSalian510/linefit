/** Rewrites every expected.json from the current code. Read the diff before you commit it. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { makeFitter } from "../core/fit.ts";
import { readParsers } from "../core/readParser.ts";

for (const entry of readdirSync("packs", { withFileTypes: true }).filter((d) => d.isDirectory())) {
  const at = (file: string) => `packs/${entry.name}/${file}`;
  const fit = makeFitter(readParsers(readFileSync(at("parser.conf"), "utf8"))[0]!, new Date("2026-12-28T06:00:00Z"));
  const results = readFileSync(at("lines.log"), "utf8").split("\n").filter(Boolean).map((line) => `  ${JSON.stringify(fit(line))}`);
  writeFileSync(at("expected.json"), `[\n${results.join(",\n")}\n]\n`);
}
