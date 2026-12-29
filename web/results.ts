import type { Checked } from "../core/check.ts";
import { flatten, type Cell } from "../core/flatten.ts";
import type { Moment, Value } from "../core/types.ts";
import type { Row } from "./messages.ts";

type Child = Node | string;
/** Builds an element. Text is always set as text, so a log line can never become part of the page. */
export function el(tag: string, props: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

type Fitted = Extract<Checked, { fits: true }>;
type Missed = Extract<Checked, { fits: false }>;

/** Adds `items` a few at a time, with a button for more. */
function inSteps<T>(items: T[], first: number, step: number, into: HTMLElement, after: HTMLElement, draw: (item: T) => Node, noun: string): void {
  let shown = 0;
  const more = el("button", { type: "button", class: "more" });
  const add = (count: number) => {
    into.append(...items.slice(shown, shown + count).map(draw));
    shown = Math.min(items.length, shown + count);
    const left = items.length - shown;
    more.textContent = `Show ${Math.min(left, step).toLocaleString("en")} more of ${left.toLocaleString("en")} ${noun}`;
    more.hidden = left === 0;
  };
  more.addEventListener("click", () => add(step));
  after.append(more);
  add(first);
}

export function drawMisses(rows: Row[], into: HTMLElement): void {
  const groups = Map.groupBy(rows, (r) => (r.result as Missed).why);
  into.replaceChildren();
  if (rows.length === 0) return;
  into.append(el("h2", {}, "Does not fit"));
  const sheet = el("div", { class: "sheet" });
  into.append(sheet);
  const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);
  const area = el("div");
  sheet.append(area);
  inSteps(sorted, 20, 20, area, sheet, ([why, items]) => {
    const list = el("ol", { class: "lines" });
    const group = el("section", { class: "group" }, el("h3", {}, ...code(why), ...(items.length > 1 ? [el("span", { class: "count" }, `${items.length.toLocaleString("en")} lines`)] : [])), list);
    inSteps(items, 3, 50, list, group, missedLine, "lines");
    return group;
  }, "reasons");
}

/** Turns the parts between backticks into code. */
function code(message: string): Child[] {
  const parts = /^(.*?)`([^]*)`(.*)$/.exec(message);
  return parts ? [parts[1]!, el("code", {}, parts[2]!), parts[3]!] : [message];
}

function missedLine(row: Row): HTMLElement {
  const { at } = row.result as Missed;
  const text = el("span", { class: "text" });
  if (at === null) text.append(row.text);
  else {
    const mark = el("span", { class: "mark" }, el("span", { class: "unseen" }, " stops here "));
    text.append(el("span", { class: "read" }, row.text.slice(0, at)), mark, el("span", { class: "rest" }, row.text.slice(at)));
  }
  return el("li", {}, el("span", { class: "n" }, String(row.n)), text);
}

export function drawFits(rows: Row[], into: HTMLElement): void {
  into.replaceChildren();
  if (rows.length === 0) return;
  // Nested fields get a column each, named by their path, such as http.status.
  const cells = new Map<Row, Map<string, Cell>>();
  const columns = new Map<string, string | null>();
  for (const r of rows) {
    const flat = flatten((r.result as Fitted).fields);
    cells.set(r, new Map(flat.map((c) => [c.name, c])));
    for (const c of flat) if (!columns.has(c.name)) columns.set(c.name, c.accessor);
  }
  const head = (name: string, accessor: string | null) => {
    const inside = accessor !== null && accessor !== `$${name}`;
    return el("th", { scope: "col", ...(inside ? { title: `Nested. In a Fluent Bit filter: ${accessor}` } : {}) }, name);
  };
  const body = el("tbody");
  const table = el("table", {},
    el("thead", {}, el("tr", {}, ...["Line", "Record time (UTC)"].map((c) => el("th", { scope: "col" }, c)), ...[...columns].map(([n, a]) => head(n, a)))), body);
  const sheet = el("div", { class: "sheet" }, el("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Fields of the lines that fit" }, table));
  into.append(el("h2", {}, "Fits"), sheet);
  inSteps(rows, 50, 200, body, sheet, (row) => {
    const { time, badTime, lost } = row.result as Fitted;
    const own = cells.get(row)!;
    const when = lost ? el("td", { class: "bad" }, "thrown away") : badTime !== null ? el("td", { class: "bad" }, `arrival, not “${badTime}”`)
      : time ? el("td", {}, showTime(time)) : el("td", { class: "none" }, "arrival");
    return el("tr", {}, el("td", { class: "n" }, String(row.n)), when,
      ...[...columns.keys()].map((c) => (own.has(c) ? el("td", {}, showValue(own.get(c)!.value)) : el("td", { class: "none" }, "–"))));
  }, "lines");
}

function showTime({ seconds, nanos }: Moment): string {
  const date = new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ");
  return nanos === 0 ? date : `${date}.${String(nanos).padStart(9, "0").replace(/0+$/, "")}`;
}

const showValue = (v: Value): string => (typeof v === "string" ? (v === "" ? "(empty)" : v)
  : typeof v === "bigint" ? String(v)
  : JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x)));
