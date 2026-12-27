import type { Checked, Line } from "../core/check.ts";
import type { Parser } from "../core/types.ts";

export type Ask =
  | { kind: "check"; parser: Parser; text: string }
  | { kind: "rank"; packs: { name: string; parser: Parser }[]; text: string };

export type Row = Line & { result: Checked };

export type Answer =
  | { kind: "start"; total: number; cut: boolean }
  | { kind: "rows"; rows: Row[] }
  | { kind: "ranked"; ranks: { name: string; fits: number }[]; total: number }
  | { kind: "refused"; message: string }
  | { kind: "done" };
