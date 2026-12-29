import { countsForRanking, makeChecker, splitLines } from "../core/check.ts";
import { makeFitter } from "../core/fit.ts";
import { Refused } from "../core/types.ts";
import type { Answer, Ask, Row } from "./messages.ts";

const RANK_LINES = 1000;
const send = (answer: Answer) => postMessage(answer);

onmessage = ({ data }: MessageEvent<Ask>) => {
  try {
    const { lines, cut } = splitLines(data.text);
    if (data.kind === "rank") {
      const some = lines.slice(0, RANK_LINES);
      send({ kind: "start", total: some.length, cut });
      const ranks = data.packs.map(({ name, parser }) => {
        const fit = makeFitter(parser);
        return { name, fits: some.filter((l) => countsForRanking(parser, fit(l.text))).length };
      });
      send({ kind: "ranked", ranks: ranks.sort((a, b) => b.fits - a.fits), total: some.length });
    } else {
      const check = makeChecker(data.parser);
      send({ kind: "start", total: lines.length, cut });
      // Report often, so that the page can tell slow work from a pattern that is stuck.
      let rows: Row[] = [];
      let last = performance.now();
      for (const line of lines) {
        rows.push({ ...line, result: check(line.text) });
        if (performance.now() - last < 100) continue;
        send({ kind: "rows", rows });
        rows = [];
        last = performance.now();
      }
      send({ kind: "rows", rows });
    }
    send({ kind: "done" });
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    send({ kind: "refused", message: e.message });
  }
};
