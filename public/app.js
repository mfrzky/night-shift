"use strict";
// Every value from the server or the input is placed with textContent, never as HTML.
const $ = (id) => document.getElementById(id);
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function readInput(inputId, sampleUrl) {
  const file = $(inputId).files[0];
  if (file) return file.text();
  const response = await fetch(sampleUrl);
  if (!response.ok) throw new Error(`Could not load sample data (HTTP ${response.status})`);
  return response.text();
}

function sourceBlock(id, source) {
  const wrap = el("div");
  const when = source.timestamp ?? `log for the shift ending ${source.shiftMorning ?? "(undated)"}`;
  wrap.append(el("div", `${id} · ${when}`, "meta"), el("blockquote", source.text));
  return wrap;
}

function itemNode(item, sources) {
  const li = el("li", undefined, item.priority);
  const origin = item.textOrigin === "summary" ? "machine summary" : "quoted from record";
  li.append(el("div", item.text), el("div", `${item.state.replaceAll("_", " ")} · ${item.category.replaceAll("_", " ")} · ${origin}`, "meta"));
  if (item.textOrigin === "summary") li.append(el("div", `Latest record (${item.latest.sourceId}): ${item.latest.quote}`, "meta"));
  for (const flag of item.flags) li.append(el("div", `⚠ ${flag}`, "flag"));
  const details = el("details");
  details.append(el("summary", `Original records (${item.refs.length})`), ...item.refs.map((id) => sourceBlock(id, sources[id])));
  li.append(details);
  return li;
}

function render(data) {
  const out = $("result");
  out.replaceChildren();
  if (data.warnings.length) {
    const box = el("div");
    box.id = "warnings";
    box.append(el("h2", "Check these first"), ...data.warnings.map((w) => el("p", w)));
    out.append(box);
  }
  for (const [priority, title] of [["act", "Act now"], ["pending", "Pending"], ["fyi", "For information"]]) {
    const items = data.items.filter((i) => i.priority === priority);
    if (!items.length) continue;
    const list = el("ul");
    list.append(...items.map((i) => itemNode(i, data.sources)));
    out.append(el("h2", `${title} (${items.length})`), list);
  }
  if (data.noFollowUp?.length) {
    const details = el("details");
    details.append(el("summary", `Records needing no follow-up (${data.noFollowUp.length})`), ...data.noFollowUp.map((id) => sourceBlock(id, data.sources[id])));
    out.append(details);
  }
}

let running = false;
async function load() {
  if (running) return;
  running = true;
  const status = $("status");
  $("retry").hidden = true;
  $("go").disabled = true;
  $("result").replaceChildren(); // never leave another morning's handover on screen
  status.className = "";
  status.textContent = "Generating handover… this can take up to a minute.";
  try {
    const events = JSON.parse(await readInput("events", "/sample/events.json"));
    const hotel = events.hotel ?? { id: "lumen-sg", name: "Lumen Boutique Hotel", timezone: "+08:00" };
    const proseText = await readInput("log", "/sample/night-logs.md");
    const response = await fetch("/handover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hotel, events: events.events ?? events, proseText, morningDate: $("morning").value }),
      signal: AbortSignal.timeout(180_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error([data.error ?? `HTTP ${response.status}`, ...(data.details ?? [])].join(" · "));
    render(data);
    status.textContent = "";
  } catch (error) {
    status.className = "error";
    status.textContent = `Failed: ${error.message}`;
    $("retry").hidden = false;
  } finally {
    running = false;
    $("go").disabled = false;
  }
}

$("form").addEventListener("submit", (event) => { event.preventDefault(); load(); });
$("retry").addEventListener("click", load);
