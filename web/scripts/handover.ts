// Every value from the server or the input is placed with textContent, never as HTML.
import { buildInput } from "./input.ts";

type Source = { text: string; timestamp: string | null; shiftMorning: string | null };
type Item = {
  text: string; priority: "act" | "pending" | "fyi"; state: string; refs: string[]; category: string;
  flags: string[]; textOrigin: string; latest: { sourceId: string; quote: string };
};
type Handover = { items: Item[]; sources: Record<string, Source>; warnings: string[]; noFollowUp: string[] };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const GROUPS = [["act", "Act now"], ["pending", "Pending"], ["fyi", "For information"]] as const;
const STATES: Record<string, string> = {
  still_open: "Still open", new_tonight: "New tonight", newly_resolved: "Resolved overnight", resolved_earlier: "Resolved earlier",
};

/** Room numbers shown beside an item come from its own text, so the tag never claims more than the line does. */
function roomTag(text: string) {
  const rooms = [...new Set(text.match(/(?<!(?:SGD|S\$|\$|Rp)\s?)(?<![\d.:,])\d{3}(?!\d|[.:,]\d)/g) ?? [])];
  const tag = el("div", rooms[0] ?? "Hotel", "room");
  if (rooms.length > 1) tag.append(el("small", `+ ${rooms.length - 1} more`));
  return tag;
}

function sourceBlock(id: string, source: Source) {
  const when = source.timestamp ?? `log for the shift ending ${source.shiftMorning ?? "(undated)"}`;
  const wrap = el("div", undefined, "source");
  wrap.append(el("div", `${id}, ${when}`), el("blockquote", source.text));
  return wrap;
}

function itemNode(item: Item, sources: Record<string, Source>) {
  const body = el("div", undefined, "body");
  const tags = el("ul", undefined, "tags");
  const origin = item.textOrigin === "summary" ? "Machine summary" : "Quoted from record";
  tags.append(...[STATES[item.state] ?? item.state, item.category.replaceAll("_", " "), origin].map((t) => el("li", t)));
  body.append(el("p", item.text, "text"), tags);
  if (item.textOrigin === "summary") body.append(el("p", `Latest record (${item.latest.sourceId}): ${item.latest.quote}`, "latest"));
  body.append(...item.flags.map((flag) => el("p", flag, "flag")));
  const details = el("details");
  details.append(el("summary", `Original records (${item.refs.length})`), ...item.refs.map((id) => sourceBlock(id, sources[id])));
  body.append(details);
  const li = el("li", undefined, `item ${item.priority}`);
  li.append(roomTag(item.text), body);
  return li;
}

function render(data: Handover) {
  const out = $("result");
  out.replaceChildren();
  if (data.items.length) {
    const tally = el("nav", undefined, "tally");
    for (const [priority, title] of GROUPS) {
      const link = el("a", undefined, priority);
      link.href = `#${priority}`;
      link.append(el("strong", String(data.items.filter((i) => i.priority === priority).length)), el("span", title));
      tally.append(link);
    }
    out.append(tally);
  }
  if (data.warnings.length) {
    const box = el("details", undefined, "check");
    box.open = data.warnings.length <= 6;
    const list = el("ul");
    list.append(...data.warnings.map((w) => el("li", w)));
    box.append(el("summary", `Check before acting (${data.warnings.length})`), list);
    out.append(box);
  }
  if (!data.items.length) out.append(el("p", "No items were produced. This is not an all-clear; read the warnings and check the feed."));
  for (const [priority, title] of GROUPS) {
    const items = data.items.filter((i) => i.priority === priority);
    if (!items.length) continue;
    const heading = el("h2", title);
    heading.id = priority;
    const list = el("ul", undefined, "items");
    list.append(...items.map((i) => itemNode(i, data.sources)));
    out.append(heading, list);
  }
  if (data.noFollowUp?.length) {
    const details = el("details", undefined, "quiet");
    details.append(el("summary", `Records needing no follow-up (${data.noFollowUp.length})`),
      ...data.noFollowUp.map((id) => sourceBlock(id, data.sources[id])));
    out.append(details);
  }
}

async function fetchText(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load sample data (HTTP ${response.status})`);
  return response.text();
}

async function readInput() {
  const eventsFile = $<HTMLInputElement>("events").files?.[0];
  const logFile = $<HTMLInputElement>("log").files?.[0];
  const sample = eventsFile || logFile
    ? { events: "{}", log: "" }
    : { events: await fetchText("/sample/events.json"), log: await fetchText("/sample/night-logs.md") };
  return buildInput((await eventsFile?.text()) ?? null, (await logFile?.text()) ?? null, sample);
}

let running = false;
async function load() {
  if (running) return;
  running = true;
  const status = $("status");
  const go = $<HTMLButtonElement>("go");
  $("retry").hidden = true;
  go.disabled = true;
  $("result").replaceChildren(); // never leave another morning's handover on screen
  status.className = "";
  status.textContent = "Reading the night's records. This can take up to a minute.";
  try {
    const { notes, ...input } = await readInput();
    const response = await fetch("/handover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, morningDate: $<HTMLInputElement>("morning").value }),
      signal: AbortSignal.timeout(180_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error([data.error ?? `HTTP ${response.status}`, ...(data.details ?? [])].join(" "));
    render({ ...data, warnings: [...notes, ...data.warnings] });
    status.textContent = "";
  } catch (error) {
    status.className = "error";
    status.textContent = `Failed: ${(error as Error).message}`;
    $("retry").hidden = false;
  } finally {
    running = false;
    go.disabled = false;
  }
}

$("form").addEventListener("submit", (event) => { event.preventDefault(); load(); });
$("retry").addEventListener("click", load);
