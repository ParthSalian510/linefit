/*
 * The truth test. Gives the same lines to real Fluent Bit and to Linefit, and fails on any difference.
 * Needs Docker. Usage: npm run truth
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { makeFitter, readJson } from "../core/fit.ts";
import { readParsers } from "../core/readParser.ts";
import type { Fit, Parser, Value } from "../core/types.ts";
import { toClassic, toYaml } from "../core/writeConfig.ts";
import { damage } from "./damage.ts";

const IMAGE = "fluent/fluent-bit:5.2.2";
const OUT = resolve("truth/out");
const DAMAGED_PER_LINE = 40;

interface Job { tag: string; label: string; parser: Parser; lines: string[]; kept: { line: string; fit: Fit }[] }

const folders = ["packs", "truth/cases"].flatMap((root) =>
  readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(root, d.name)));

const jobs: Job[] = [];
let parsersFile = "";
let yamlFile = "parsers:\n";
for (const folder of folders) {
  const conf = readFileSync(join(folder, "parser.conf"), "utf8");
  const good = readFileSync(join(folder, "lines.log"), "utf8").split("\n").filter((l) => l.trim() !== "");
  const lines = [...good, ...damage(good, DAMAGED_PER_LINE)];
  const add = (parser: Parser, how: string) => {
    const fit = makeFitter(parser);
    const kept = lines.map((line) => ({ line, fit: fit(line) })).filter((k) => !(k.fit.fits && k.fit.lost));
    const tag = `job${jobs.length}`;
    jobs.push({ tag, label: `${folder.replaceAll("\\", "/")} ${parser.name}${how}`, parser, lines, kept });
    return tag;
  };
  for (const parser of readParsers(conf)) add(parser, "");
  let n = jobs.length - readParsers(conf).length;
  parsersFile += conf.replace(/^(\s*name\s+)\S+/gim, (_, start: string) => `${start}job${n++}`) + "\n";
  // The files people download must work too, in both forms.
  for (const parser of readParsers(conf)) {
    parsersFile += toClassic({ ...parser, name: add(parser, " (downloaded .conf)") });
    yamlFile += toYaml({ ...parser, name: add(parser, " (downloaded .yaml)") }).replace("parsers:\n", "");
  }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "in"), { recursive: true });
mkdirSync(join(OUT, "got"), { recursive: true });
writeFileSync(join(OUT, "parsers.conf"), parsersFile);
writeFileSync(join(OUT, "parsers.yaml"), yamlFile);
let config = "[SERVICE]\n    Flush 1\n    Log_Level error\n    Parsers_File /work/parsers.conf\n    Parsers_File /work/parsers.yaml\n";
for (const job of jobs) {
  writeFileSync(join(OUT, "in", job.tag), job.lines.join("\n") + "\n");
  config += `[INPUT]\n    Name tail\n    Tag ${job.tag}\n    Path /work/in/${job.tag}\n    Parser ${job.tag}\n    Read_from_Head On\n`;
}
config += "[OUTPUT]\n    Name file\n    Match *\n    Path /work/got\n";
writeFileSync(join(OUT, "fluent-bit.conf"), config);

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const started = Date.now() / 1000 - 5;
const id = docker("run", "-d", "-v", `${OUT}:/work`, IMAGE, "/fluent-bit/bin/fluent-bit", "-c", "/work/fluent-bit.conf").trim();
const got = (job: Job): string[] => {
  const file = join(OUT, "got", job.tag);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
};
try {
  // Stop when every record is there, or when nothing new has come for eight seconds.
  let before = -1;
  let quiet = 0;
  while (quiet < 8 && jobs.some((j) => got(j).length < j.kept.length)) {
    await new Promise((r) => setTimeout(r, 1000));
    const total = jobs.reduce((sum, j) => sum + got(j).length, 0);
    quiet = total === before ? quiet + 1 : 0;
    before = total;
  }
} finally {
  const logs = execFileSync("sh", ["-c", `docker logs ${id} 2>&1 | tail -20`], { encoding: "utf8" });
  if (logs.includes("[error]")) console.log(logs);
  docker("rm", "-f", id);
}

const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x));
/** Key order does not matter, and neither do the prototypes of the objects. */
const same = (a: Value, b: Value) => isDeepStrictEqual(structuredClone(a), structuredClone(b));

let checked = 0;
let different = 0;
let unsure = 0;
for (const job of jobs) {
  const real = got(job);
  if (real.length !== job.kept.length) {
    different++;
    console.log(`DIFFERENT ${job.label}: Fluent Bit wrote ${real.length} records, Linefit expected ${job.kept.length}`);
    const at = job.kept.findIndex((k, i) => compare(k.fit, real[i] ?? "", k.line));
    for (const k of [at - 1, at, at + 1]) console.log(`  ${show(job.kept[k]?.line)}  Linefit ${show(job.kept[k]?.fit)}\n    Fluent Bit ${real[k]}`);
    continue;
  }
  let shown = 0;
  checked += job.lines.length - job.kept.length;
  job.kept.forEach(({ line, fit }, i) => {
    checked++;
    if (!fit.fits && fit.unsure) {
      unsure++;
      return;
    }
    const why = compare(fit, real[i]!, line);
    if (!why) return;
    different++;
    if (shown++ < 9) console.log(`DIFFERENT ${job.label}\n  line        ${show(line)}\n  ${why}`);
  });
  if (shown > 9) console.log(`  and ${shown - 9} more for ${job.label}`);
}
console.log(`${checked} lines compared with Fluent Bit 5.2.2 across ${jobs.length} parsers, ${different} different, ${unsure} where Linefit says it is not sure`);
process.exitCode = different || !checked ? 1 : 0;

function compare(ours: Fit, record: string, line: string): string | null {
  const m = /^job\d+: \[(\d+)\.(\d{9}), (.*)\]$/.exec(record);
  if (!m) return `cannot read     ${record}`;
  const fields = readJson(m[3]!);
  const wanted: Value = ours.fits ? ours.fields : { log: line };
  if (!same(fields, wanted)) return `Fluent Bit  ${show(fields)}\n  Linefit     ${ours.fits ? show(wanted) : "does not fit"}`;
  const time = ours.fits ? ours.time : null;
  const seconds = Number(BigInt.asIntN(64, BigInt(m[1]!)));
  const right = time ? seconds === time.seconds && Number(m[2]) === time.nanos : seconds >= started && seconds <= Date.now() / 1000 + 5;
  return right ? null : `Fluent Bit  time ${seconds}.${m[2]}\n  Linefit     time ${time ? `${time.seconds}.${String(time.nanos).padStart(9, "0")}` : "of arrival"}`;
}
