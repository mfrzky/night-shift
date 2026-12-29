// Every value from the server or the input is placed with textContent, never as HTML.
import { plainMessage, roomsIn, sourceLabel, type Source } from "./plain.ts";

type Item = {
  text: string; priority: "act" | "pending" | "fyi"; state: string; refs: string[];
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
const VIEWS = ["dashboard", "tasks", "rooms", "notes"] as const;

let data: Handover | null = null;
let filter: "all" | Item["priority"] = "all";
// Logged records keep the room in a field of its own, not always in their text.
let roomOf = new Map<string, string>();
const noteTitle = (id: string, source: Source) =>
  roomOf.has(id) ? `Room ${roomOf.get(id)}, ${sourceLabel(id, source)}` : sourceLabel(id, source);

/** The number beside an item comes from its own text, so the tag never claims more than the line does. */
function roomTag(text: string) {
  const rooms = roomsIn(text);
  const tag = el("div", rooms[0] ?? "Hotel", "room");
  if (rooms.length > 1) tag.append(el("small", `+ ${rooms.length - 1} more`));
  return tag;
}

function sourceBlock(id: string, source: Source) {
  const wrap = el("div", undefined, "source");
  wrap.append(el("div", noteTitle(id, source)), el("blockquote", source.text));
  return wrap;
}

function itemRow(item: Item, sources: Record<string, Source>) {
  const what = el("td");
  what.append(el("p", item.text, "text"), ...item.flags.map((flag) => el("p", plainMessage(flag, sources), "flag")));
  const details = el("details");
  details.append(el("summary", `See original notes (${item.refs.length})`));
  if (item.textOrigin === "summary") {
    details.append(el("p", `Latest note (${sourceLabel(item.latest.sourceId, sources[item.latest.sourceId])}): ${item.latest.quote}`, "latest"));
  }
  details.append(...item.refs.map((id) => sourceBlock(id, sources[id])));
  what.append(details);
  const room = el("td");
  room.append(roomTag(item.text));
  const status = el("td");
  status.append(el("strong", STATES[item.state] ?? item.state), el("small", item.textOrigin === "summary" ? "Automatic summary" : "Original wording"));
  const row = el("tr", undefined, item.priority);
  row.append(room, what, status);
  return row;
}

function itemList(items: Item[], sources: Record<string, Source>) {
  const head = el("tr");
  head.append(...["Room", "What happened", "Status"].map((title) => el("th", title)));
  const thead = el("thead");
  thead.append(head);
  const body = el("tbody");
  body.append(...items.map((i) => itemRow(i, sources)));
  const table = el("table", undefined, "tasks");
  table.append(thead, body);
  return table;
}

function grouped(items: Item[], sources: Record<string, Source>) {
  return GROUPS.flatMap(([priority, title]) => {
    const matching = items.filter((i) => i.priority === priority);
    return matching.length ? [el("h2", title), itemList(matching, sources)] : [];
  });
}

function warningBox({ warnings, sources }: Handover) {
  const messages = [...new Set(warnings.map((w) => plainMessage(w, sources)))];
  if (!messages.length) return [];
  const box = el("details", undefined, "check");
  box.open = messages.length <= 6;
  const list = el("ul");
  list.append(...messages.map((w) => el("li", w)));
  box.append(el("summary", `Please check (${messages.length})`), list);
  return [box];
}

function dashboard(d: Handover) {
  const tally = el("div", undefined, "tally");
  for (const [priority, title] of GROUPS) {
    const card = el("a", undefined, priority);
    card.href = "#tasks";
    card.addEventListener("click", () => { filter = priority; });
    card.append(el("strong", String(d.items.filter((i) => i.priority === priority).length)), el("span", title));
    tally.append(card);
  }
  const changes = el("p", ["new_tonight", "still_open", "newly_resolved"]
    .map((state) => `${STATES[state]}: ${d.items.filter((i) => i.state === state).length}`).join(". "), "changes");
  const urgent = d.items.filter((i) => i.priority === "act");
  return [tally, changes, ...warningBox(d), el("h2", "Do these first"),
    urgent.length ? itemList(urgent, d.sources) : el("p", "Nothing is marked for action. Check the other tasks and warnings.")];
}

function tasks(d: Handover) {
  const bar = el("div", undefined, "filters");
  for (const [value, title] of [["all", "All"], ...GROUPS] as const) {
    const button = el("button", title);
    button.type = "button";
    button.setAttribute("aria-pressed", String(filter === value));
    button.addEventListener("click", () => { filter = value; show(); });
    bar.append(button);
  }
  const shown = d.items.filter((i) => filter === "all" || i.priority === filter);
  return [bar, ...(shown.length ? grouped(shown, d.sources) : [el("p", "No tasks in this group.")])];
}

function rooms(d: Handover) {
  const byRoom = new Map<string, Item[]>();
  for (const item of d.items) {
    const named = roomsIn(item.text);
    for (const room of named.length ? named : ["No room number"]) byRoom.set(room, [...(byRoom.get(room) ?? []), item]);
  }
  return [...byRoom].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .flatMap(([room, items]) => [el("h2", /^\d/.test(room) ? `Room ${room}` : room), itemList(items, d.sources)]);
}

const PER_PAGE = 10;

function notes(d: Handover) {
  const search = el("input");
  search.type = "search";
  search.placeholder = "Search the notes, for example 309";
  search.setAttribute("aria-label", "Search the notes");
  const body = el("tbody");
  const table = el("table", undefined, "notes");
  const head = el("tr");
  head.append(...["When", "Room", "Note (click to read it all)"].map((title) => el("th", title)));
  const thead = el("thead");
  thead.append(head);
  table.append(thead, body);
  const previous = el("button", "Previous");
  const next = el("button", "Next");
  previous.type = next.type = "button";
  const position = el("span");
  const pager = el("div", undefined, "pager");
  pager.append(previous, position, next);

  let page = 0;
  const fill = () => {
    const wanted = search.value.trim().toLowerCase();
    const found = Object.entries(d.sources).filter(([id, s]) => `${noteTitle(id, s)} ${s.text}`.toLowerCase().includes(wanted));
    const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    body.replaceChildren(...found.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map(([id, s]) => {
      const note = el("details");
      note.append(el("summary", s.text));
      const cell = el("td");
      cell.append(note);
      const row = el("tr");
      row.append(el("td", sourceLabel(id, s)), el("td", roomOf.get(id) ?? (roomsIn(s.text).join(", ") || "-")), cell);
      return row;
    }));
    position.textContent = found.length ? `Page ${page + 1} of ${pages} (${found.length} notes)` : "No notes match.";
    previous.disabled = page === 0;
    next.disabled = page >= pages - 1;
  };
  search.addEventListener("input", () => { page = 0; fill(); });
  previous.addEventListener("click", () => { page -= 1; fill(); });
  next.addEventListener("click", () => { page += 1; fill(); });
  fill();
  return [search, table, pager];
}

/** Draws the view named in the address, from the handover already loaded. */
function show() {
  const view = VIEWS.find((v) => `#${v}` === location.hash) ?? "dashboard";
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".menu a")) {
    if (link.hash === `#${view}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (!data) return $("result").replaceChildren();
  if (!data.items.length) {
    return $("result").replaceChildren(...warningBox(data), el("p", "No items were produced. This is not an all-clear; check the feed."));
  }
  $("result").replaceChildren(...{ dashboard, tasks, rooms, notes }[view](data));
}

async function fetchText(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load the night's records (HTTP ${response.status})`);
  return response.text();
}

let running = false;
async function load() {
  if (running) return;
  running = true;
  const status = $("status");
  const go = $<HTMLButtonElement>("go");
  $("retry").hidden = true;
  go.disabled = true;
  data = null;
  show(); // never leave another morning's handover on screen
  status.className = "";
  const started = Date.now();
  const tick = () => {
    status.textContent = `Reading the night's records. This can take up to a minute. ${Math.round((Date.now() - started) / 1000)} seconds so far.`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  $("reading").textContent = "Opening the records.";
  $("loading").hidden = false;
  $("waiting").hidden = false;
  try {
    const { hotel, events } = JSON.parse(await fetchText("/sample/events.json"));
    const proseText = await fetchText("/sample/night-logs.md");
    roomOf = new Map((events as { id: string; room: string | null }[]).flatMap((e) => (e.room ? [[e.id, e.room]] : [])));
    $("reading").textContent = `Reading ${events.length} system records and the handwritten night log.`;
    const response = await fetch("/handover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hotel, events, proseText, morningDate: $<HTMLInputElement>("morning").value }),
      signal: AbortSignal.timeout(180_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error([body.error ?? `HTTP ${response.status}`, ...(body.details ?? [])].join(" "));
    data = body as Handover;
    clearInterval(timer);
    status.textContent = "";
    show();
  } catch (error) {
    clearInterval(timer);
    status.className = "error";
    status.textContent = `Failed: ${(error as Error).message}`;
    $("retry").hidden = false;
  } finally {
    clearInterval(timer);
    $("loading").hidden = true;
    $("waiting").hidden = true;
    running = false;
    go.disabled = false;
  }
}

$("form").addEventListener("submit", (event) => { event.preventDefault(); load(); });
$("retry").addEventListener("click", load);
window.addEventListener("hashchange", show);
load();
