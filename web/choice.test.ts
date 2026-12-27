import assert from "node:assert/strict";
import { test } from "node:test";
import { keepChoice } from "./choice.ts";

test("editing the parser box keeps the parser that was chosen", () => {
  const cases: [string[], number, string[], number, string][] = [
    [["one", "two"], 1, ["one", "two"], 1, "same names"],
    [["one", "two"], 1, ["zero", "one", "two"], 2, "one was added above it"],
    [["one", "two"], 1, ["one", "twoo"], 1, "it is being renamed"],
    [["one", "two"], 1, ["one"], 0, "it was removed"],
    [["a", "a"], 1, ["a", "a"], 1, "two share a name"],
    [[], -1, ["one", "two"], 0, "nothing was chosen yet"],
  ];
  for (const [before, at, after, want, why] of cases) assert.equal(keepChoice(before, at, after), want, why);
});
