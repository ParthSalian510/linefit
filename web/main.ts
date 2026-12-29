import { MAX_BYTES, MAX_LINES, parserWarnings } from "../core/check.ts";
import { readParsers } from "../core/readParser.ts";
import { Refused, type Parser } from "../core/types.ts";
import { toClassic, toYaml } from "../core/writeConfig.ts";
import { keepChoice } from "./choice.ts";
import type { Row } from "./messages.ts";
import { PACKS } from "./packs.ts";
import { drawFits, drawMisses, el } from "./results.ts";
import { run, stop } from "./run.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lines = $<HTMLTextAreaElement>("lines");
const parserBox = $<HTMLTextAreaElement>("parser");
const pack = $<HTMLSelectElement>("pack");
const which = $<HTMLSelectElement>("which");
const verdict = $("verdict");
const warnings = $("warnings");
const ranking = $("ranking");
const count = (n: number) => n.toLocaleString("en");
const plural = (n: number, one: string) => `${count(n)} ${one}${n === 1 ? "" : "s"}`;

/** A file too big for the text box is kept here instead. */
let file: { name: string; text: string; cut: boolean } | null = null;
let tested: { parser: Parser; fits: number; total: number } | null = null;

const currentText = () => file?.text ?? lines.value.slice(0, MAX_BYTES);

function clearResult(message = ""): void {
  stop();
  tested = null;
  verdict.replaceChildren(message);
  verdict.classList.remove("failed");
  $("downloads").hidden = true;
  $("misses").replaceChildren();
  $("fits").replaceChildren();
  warnings.replaceChildren();
}

function fail(message: string): void {
  clearResult(message);
  verdict.classList.add("failed");
}

function chosenParser(): Parser {
  const parsers = readParsers(parserBox.value);
  const names = parsers.map((p) => p.name);
  const chosen = keepChoice([...which.options].map((o) => o.value), which.selectedIndex, names);
  which.replaceChildren(...names.map((n) => el("option", { value: n }, n)));
  which.selectedIndex = chosen;
  $("which-row").hidden = parsers.length < 2;
  return parsers[chosen]!;
}

function check(): void {
  cancelFind();
  let parser: Parser;
  let notes: string[];
  if (parserBox.value.trim() === "") return clearResult("Add a parser to test these lines.");
  try {
    parser = chosenParser();
    notes = parserWarnings(parser);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    return fail(e.message);
  }
  if (currentText().trim() === "") return clearResult("Add some log lines to test this parser.");

  const rows: Row[] = [];
  let total = 0;
  run({ kind: "check", parser, text: currentText() }, {
    answer(a) {
      if (a.kind === "refused") fail(a.message);
      if (a.kind === "start") {
        total = a.total;
        if (a.cut) notes.push(`Only the first ${count(MAX_LINES)} lines were read.`);
        else if (file?.cut || lines.value.length > MAX_BYTES) notes.push("Only the first 5 MB were read.");
      }
      if (a.kind === "rows") rows.push(...a.rows);
      if (a.kind === "done") show(parser, rows, total, notes);
    },
    stuck: () => fail(`This pattern is too slow. It spent more than 2 seconds ${rows.length ? `after line ${rows.at(-1)!.n}` : "on the first lines"}, and could hold up Fluent Bit too. Look for a repeat inside a repeat, such as (a+)+.`),
    broken: () => fail("Something went wrong in Linefit itself. Please report it on GitHub, with made-up lines."),
  });
}

function show(parser: Parser, rows: Row[], total: number, notes: string[]): void {
  const good = rows.filter((r) => r.result.fits);
  const bad = rows.filter((r) => !r.result.fits);
  clearResult();
  tested = { parser, fits: good.length, total };
  verdict.append(el("strong", {}, count(good.length)), ` of ${plural(total, "line")} ${total === 1 ? "fits" : "fit"}`);
  $("downloads").hidden = false;

  const wrongTime = good.filter((r) => r.result.fits && r.result.badTime !== null).length;
  if (wrongTime) notes.push(`${plural(wrongTime, "line")} ${wrongTime === 1 ? "has" : "have"} a time that does not match Time_Format. Fluent Bit uses the time of arrival instead${parser.format === "regex" ? " and drops the field" : ""}.`);
  const lost = good.filter((r) => r.result.fits && r.result.lost).length;
  if (lost) notes.push(`${plural(lost, "line")} ${lost === 1 ? "has" : "have"} a date Fluent Bit cannot store, such as one before 1970. It throws ${lost === 1 ? "that record" : "those records"} away without a warning.`);
  warnings.replaceChildren(...notes.map((n) => el("li", {}, n)));
  drawMisses(bad, $("misses"));
  drawFits(good, $("fits"));
}

let waiting = 0;
let finding = false;
/** A new check stops a search for a pack, so its "Trying" message must go too. */
function cancelFind(): void {
  if (finding) ranking.hidden = true;
  finding = false;
}
const soon = () => {
  clearTimeout(waiting);
  waiting = window.setTimeout(check, 250);
};

/* Lines */
const ownLines = () => { $("example").hidden = true; };
lines.addEventListener("input", () => {
  ownLines();
  ranking.hidden = true;
  soon();
});
$("clear").addEventListener("click", () => {
  ownLines();
  useFile(null);
  lines.value = "";
  ranking.hidden = true;
  check();
  lines.focus();
});
$("choose").addEventListener("click", () => $("file").click());
$<HTMLInputElement>("file").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  if (input.files?.[0]) void open(input.files[0]);
  input.value = "";
});
const drop = $("drop");
addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  drop.classList.add("over");
});
addEventListener("dragleave", (e) => { if (!e.relatedTarget) drop.classList.remove("over"); });
addEventListener("drop", (e) => {
  drop.classList.remove("over");
  if (!e.dataTransfer?.files[0]) return;
  e.preventDefault();
  void open(e.dataTransfer.files[0]);
});

async function open(from: File): Promise<void> {
  const text = await from.slice(0, MAX_BYTES).text();
  const cut = from.size > MAX_BYTES;
  ranking.hidden = true;
  if (text.includes("\0")) return fail(`${from.name} is not a plain text file.`);
  ownLines();
  if (cut || text.length > 300_000) useFile({ name: from.name, text, cut });
  else {
    useFile(null);
    lines.value = text;
  }
  check();
}

function useFile(next: typeof file): void {
  file = next;
  lines.hidden = file !== null;
  $("file-note").hidden = file === null;
  $("file-note").textContent = file ? `Reading ${file.name}. It is too long to show here. Press Clear to go back to pasting.` : "";
}

/* Parser */
parserBox.addEventListener("input", () => {
  pack.value = "";
  soon();
});
which.addEventListener("change", check);
pack.append(el("option", { value: "" }, "your own"), ...PACKS.map((p) => el("option", { value: p.name }, p.name)));
pack.addEventListener("change", () => usePack(pack.value));

function usePack(name: string): void {
  const found = PACKS.find((p) => p.name === name);
  parserBox.value = found?.parser ?? "";
  pack.value = found?.name ?? "";
  check();
}

$("find").addEventListener("click", () => {
  clearTimeout(waiting);
  const text = currentText();
  ranking.hidden = false;
  if (text.trim() === "") return ranking.replaceChildren("Add some log lines first.");
  ranking.replaceChildren("Trying every pack…");
  finding = true;
  run({ kind: "rank", packs: PACKS.map((p) => ({ name: p.name, parser: readParsers(p.parser)[0]! })), text }, {
    answer(a) {
      if (a.kind !== "ranked") return;
      finding = false;
      const some = a.ranks.filter((r) => r.fits > 0);
      if (some.length === 0) ranking.replaceChildren(`None of the ${PACKS.length} packs fit these lines. Paste your own parser, or ask for a pack on GitHub.`);
      else ranking.replaceChildren(...some.map((r) => {
        const use = el("button", { type: "button" }, `${r.name}, ${count(r.fits)} of ${count(a.total)}`);
        use.addEventListener("click", () => usePack(r.name));
        return use;
      }));
      usePackIfBest(some);
    },
    stuck: () => stopFind("This took too long. Try fewer lines."),
    broken: () => stopFind("Something went wrong in Linefit itself."),
  });
});

function stopFind(message: string): void {
  finding = false;
  ranking.replaceChildren(message);
}

/** Uses the best pack straight away when the parser box holds nothing of the person's own. */
function usePackIfBest(ranks: { name: string }[]): void {
  const own = pack.value === "" && parserBox.value.trim() !== "";
  if (!own && ranks[0]) usePack(ranks[0].name);
  else check();
}

/* Downloads */
function save(kind: "conf" | "yaml"): void {
  if (!tested) return;
  const { parser, fits, total } = tested;
  const name = `parsers-${parser.name.replace(/[^\w-]+/g, "-")}.${kind}`;
  const note = `# Checked with Linefit: ${count(fits)} of ${plural(total, "line")} ${total === 1 ? "fits" : "fit"}.
# Save this file next to your Fluent Bit config, then add:
#   in [SERVICE]   Parsers_File ${name}
#   in [INPUT]     Parser ${parser.name}
`;
  const link = el("a", { download: name }) as HTMLAnchorElement;
  link.href = URL.createObjectURL(new Blob([note + (kind === "conf" ? toClassic(parser) : toYaml(parser))], { type: "text/plain" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$("save-conf").addEventListener("click", () => save("conf"));
$("save-yaml").addEventListener("click", () => save("yaml"));

/* Copy: for pasting into a parsers file you already have, so without the advice about saving one. */
/** Some browsers inside other apps refuse the clipboard but still allow this older way. */
function copyTheOldWay(text: string): boolean {
  const before = document.activeElement as HTMLElement | null;
  const box = el("textarea", { readonly: "" }) as HTMLTextAreaElement;
  box.value = text;
  // 16px stops iPhones zooming in when the box takes focus.
  box.style.cssText = "position:fixed;inset:0 auto auto 0;width:1px;height:1px;opacity:0;font-size:16px";
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, text.length); // select() alone selects nothing on iPhones
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    box.remove();
    before?.focus({ preventScroll: true });
  }
}
/** When no way of copying works, show the text selected, so the person can copy it by hand. */
const byHand = $("copy-by-hand") as HTMLTextAreaElement;
function showForCopyingByHand(text: string): void {
  byHand.value = text;
  byHand.hidden = false;
  byHand.focus({ preventScroll: true });
  byHand.select();
  byHand.setSelectionRange(0, text.length);
  byHand.scrollIntoView({ block: "nearest" });
}
const copied = $("copied");
let clearCopied: ReturnType<typeof setTimeout> | undefined;
$("copy-conf").addEventListener("click", async () => {
  if (!tested) return;
  const { parser, fits, total } = tested;
  clearTimeout(clearCopied);
  copied.textContent = ""; // so that a second "Copied" is read out too
  byHand.hidden = true;
  const text = `# Checked with Linefit: ${count(fits)} of ${plural(total, "line")} ${total === 1 ? "fits" : "fit"}.\n${toClassic(parser)}`;
  let ok: boolean;
  if (!window.isSecureContext || !navigator.clipboard?.writeText) {
    // Copy straight away, while the tap still counts. Safari forgets it after an await.
    ok = copyTheOldWay(text);
  } else {
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = copyTheOldWay(text);
    }
  }
  if (!ok) showForCopyingByHand(text);
  copied.textContent = ok ? "Copied" : "This browser will not copy. The text below is selected: copy it from there.";
  clearCopied = setTimeout(() => { copied.textContent = ""; }, ok ? 3000 : 10000);
});

/* Start with an example, so that the first thing anyone sees is a result. */
const example = PACKS.find((p) => p.name === "sshd")!;
lines.value = example.lines;
usePack(example.name);
