import type { Answer, Ask } from "./messages.ts";
import CheckWorker from "./worker.ts?worker&inline";

/** A pattern that says nothing for this long is stuck on one line. */
const STUCK_AFTER = 2000;
let current: Worker | null = null;
let timer = 0;

/** Runs one job off the page's own thread. Starting a new one stops the old one. */
export function run(ask: Ask, on: { answer: (a: Answer) => void; stuck: () => void; broken: () => void }): void {
  stop();
  const worker = new CheckWorker();
  current = worker;
  const wait = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      stop();
      on.stuck();
    }, STUCK_AFTER);
  };
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if (worker !== current) return;
    if (data.kind === "done" || data.kind === "refused") stop();
    else wait();
    on.answer(data);
  };
  worker.onerror = () => {
    if (worker !== current) return;
    stop();
    on.broken();
  };
  // The clock starts at the first answer, so a slow start is not blamed on the pattern.
  worker.postMessage(ask);
}

export function stop(): void {
  clearTimeout(timer);
  current?.terminate();
  current = null;
}
