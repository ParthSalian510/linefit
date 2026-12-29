/* Spreads a nested record over columns for the page. Fluent Bit itself keeps the record nested. */
import type { Value } from "./types.ts";

export interface Cell {
  /** The column name, such as http.status or tags[0]. A top-level field keeps its own name. */
  name: string;
  /** How a Fluent Bit filter reaches the value, such as $http['status'], or null when there is no safe way to write it. */
  accessor: string | null;
  value: Value;
}

const isMap = (v: Value): v is { [key: string]: Value } => v !== null && typeof v === "object" && !Array.isArray(v);
const isNested = (v: Value) => (isMap(v) ? Object.keys(v).length > 0 : Array.isArray(v) && v.length > 0 && v.some((x) => x !== null && typeof x === "object"));

/**
 * Objects open into one column per key. Lists open into one column per item only when they hold objects or lists,
 * so a list of plain values, such as tags, stays in one cell.
 */
export function flatten(fields: Record<string, Value>): Cell[] {
  const cells: Cell[] = [];
  const walk = (name: string, accessor: string | null, value: Value) => {
    if (!isNested(value)) return void cells.push({ name, accessor, value });
    if (Array.isArray(value)) value.forEach((item, i) => walk(`${name}[${i}]`, accessor && `${accessor}[${i}]`, item));
    else {
      for (const [key, item] of Object.entries(value as Record<string, Value>)) {
        const plain = /^[A-Za-z_][\w-]*$/.test(key);
        walk(plain ? `${name}.${key}` : `${name}[${JSON.stringify(key)}]`, accessor && !/['\\]/.test(key) ? `${accessor}['${key}']` : null, item);
      }
    }
  };
  for (const [key, value] of Object.entries(fields)) walk(key, /^[\w-]+$/.test(key) ? `$${key}` : null, value);
  return cells;
}
