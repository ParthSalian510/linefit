import type { Parser } from "./types.ts";

/** The settings worth writing, in the usual order. `plain` values are safe in YAML without quotes. */
function settings(p: Parser): { key: string; value: string; plain?: boolean }[] {
  const list: { key: string; value: string; plain?: boolean }[] = [
    { key: "Name", value: p.name },
    { key: "Format", value: p.format, plain: true },
  ];
  if (p.regex !== null) list.push({ key: "Regex", value: p.regex });
  if (p.timeFormat !== null || p.timeKey !== "time") list.push({ key: "Time_Key", value: p.timeKey });
  if (p.timeFormat !== null) list.push({ key: "Time_Format", value: p.timeFormat });
  if (p.timeKeep) list.push({ key: "Time_Keep", value: "On", plain: true });
  if (p.timeOffset !== 0) list.push({ key: "Time_Offset", value: offset(p.timeOffset) });
  if (!p.skipEmpty) list.push({ key: "Skip_Empty_Values", value: "Off", plain: true });
  const types = Object.entries(p.types).map(([field, type]) => `${field}:${type}`).join(" ");
  if (types) list.push({ key: "Types", value: types });
  if (p.noBareKeys) list.push({ key: "Logfmt_No_Bare_Keys", value: "On", plain: true });
  if (p.decoder) {
    const { replace, field, action } = p.decoder;
    list.push({ key: replace ? "Decode_Field_As" : "Decode_Field", value: ["json", field, ...(action ? [action] : [])].join(" ") });
  }
  return list;
}

function offset(seconds: number): string {
  const minutes = Math.abs(seconds) / 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${seconds < 0 ? "-" : "+"}${two(Math.floor(minutes / 60))}${two(minutes % 60)}`;
}

export function toClassic(parser: Parser): string {
  return `[PARSER]\n${settings(parser).map((s) => `    ${s.key.padEnd(18)} ${s.value}\n`).join("")}`;
}

export function toYaml(parser: Parser): string {
  const lines = settings(parser).map((s) =>
    `${s.key.toLowerCase()}: ${s.plain ? s.value.toLowerCase() : `'${s.value.replaceAll("'", "''")}'`}\n`);
  return `parsers:\n  - ${lines.join("    ")}`;
}
