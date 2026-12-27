import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { damage } from "../truth/damage.ts";
import { makeFitter } from "./fit.ts";
import { readParsers } from "./readParser.ts";
import { translate } from "./translate.ts";
import { describeStop, makeStopFinder } from "./stop.ts";

const stop = (pattern: string, line: string) => makeStopFinder(readParsers(pattern)[0]!)(line);
/** Shows the line with a mark where it stopped, then the message. */
const say = (pattern: string, line: string) => {
  const s = stop(pattern, line);
  return s && `${line.slice(0, s.at)}|${line.slice(s.at)} ${describeStop(s)}`;
};
const pack = (name: string) => readParsers(readFileSync(`packs/${name}/parser.conf`, "utf8"))[0]!;

test("names the field it was reading", () => {
  assert.equal(say("^(?<id>\\d+) (?<code>\\d{3})$", "7 20x"), "7 |20x Expected `\\d{3}` here, for the field code.");
});

test("names the next field when plain text is missing, and joins letters into words", () => {
  assert.equal(say("^(?<a>\\w+) user=(?<b>.*)$", "x name=q"), "x |name=q Expected `user=` here, before the field b.");
});

test("goes inside a field to find the exact spot", () => {
  assert.equal(say("^(?<time>\\d{4}-\\d\\d) (?<m>.*)$", "2026/12 hi"), "2026|/12 hi Expected `-` here, for the field time.");
});

test("treats either-or as one part", () => {
  assert.equal(say("^(?<r>Accepted|Failed) (?<m>.*)$", "Closed x"), "|Closed x Expected `Accepted|Failed` here, for the field r.");
});

test("says when the line ended too early, or went on too long", () => {
  assert.equal(say('^"(?<m>\\w+)" (?<c>\\d+)$', '"GET'), '"GET| The line ends here, but the parser still wants `" ` before the field c.');
  assert.equal(say("^(?<n>\\d+)$", "12ab"), "12|ab Expected the line to end here.");
});

test("says when the start of an open pattern is nowhere in the line", () => {
  assert.equal(describeStop(stop("time=(?<t>\\d+)", "level=info")!), 'Found `time=` nowhere in this line. It comes before the field t.');
});

test("says nothing when it cannot be worked out", () => {
  assert.equal(stop("^(?<a>\\d+)$|^(?<b>[a-z]+)$", "??"), null);
  assert.equal(makeStopFinder(pack("docker-json"))("{"), null);
});

test("does not mark a line that fits", () => {
  assert.equal(stop("^(?<a>\\d+)$", "12"), null);
});

test("real packs give a useful answer", () => {
  const nginx = makeStopFinder(pack("nginx"));
  const cut = '192.0.2.10 - - [27/Dec/2026:10:01:25 +0530] "GET /cut-off HTT';
  assert.deepEqual(nginx(cut), { at: cut.length, where: "end", wants: { kind: "text", text: '" ' }, field: "code", inField: false, skipped: [] });
  const half = makeStopFinder(pack("apache"))('192.0.2.10 - - [27/Dec/2026:10:01:23 +0530] "-" 400 0 "-" "-')!;
  assert.equal(half.at, 53);
  assert.equal(describeStop(half), "Expected the line to end here, or the optional part with referer and agent to fit.");
  assert.equal(makeStopFinder(pack("sshd"))("Dec 27 10:01:20 web01 sshd[4121]: Accepted publickey")?.field, "user");
  const sshd = makeStopFinder(pack("sshd"))("Dec 27 10:01:24 web01 sshd[4124]: Connection closed by 198.51.100.3 port 61000");
  assert.equal(sshd?.at, 34);
  assert.equal(sshd?.field, "result");
});

test("every broken line in the truth test gets a mark that holds up", () => {
  let marked = 0;
  for (const root of ["packs", "truth/cases"]) {
    for (const d of readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      const good = readFileSync(`${root}/${d.name}/lines.log`, "utf8").split("\n").filter(Boolean);
      const lines = [...good, ...damage(good, 15)];
      for (const parser of readParsers(readFileSync(`${root}/${d.name}/parser.conf`, "utf8"))) {
        if (parser.format !== "regex") continue;
        const fit = makeFitter(parser);
        const find = makeStopFinder(parser);
        const matches = translate(parser.regex!).regex;
        for (const line of lines) {
          const s = find(line);
          // A pattern can match without catching any field. Fluent Bit rejects that too, but no spot is to blame.
          if (fit(line).fits || matches.test(line)) assert.equal(s, null, `${parser.name}: ${line}`);
          else {
            assert.ok(s, `${parser.name}: no mark for ${line}`);
            assert.ok(s.at >= 0 && s.at <= line.length);
            assert.equal(s.where === "end", s.at === line.length && s.where !== "nowhere", line);
            marked++;
          }
        }
      }
    }
  }
  assert.ok(marked > 2000, `only ${marked} lines were marked`);
});
