const read = (files: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [path.split("/").at(-2)!, text as string]));

const parsers = read(import.meta.glob("../packs/*/parser.conf", { query: "?raw", import: "default", eager: true }));
const samples = read(import.meta.glob("../packs/*/lines.log", { query: "?raw", import: "default", eager: true }));

export interface Pack { name: string; parser: string; lines: string }

export const PACKS: Pack[] = Object.keys(parsers).sort().map((name) => ({ name, parser: parsers[name]!, lines: samples[name]! }));
