// Deterministic half: verifies what the model returned against the sources, then derives state and priority.
import type { Extraction } from "./llm.ts";
import type { Source } from "./sources.ts";
import { shiftMorning } from "./time.ts";

export type State = "still_open" | "newly_resolved" | "new_tonight" | "resolved_earlier";
export type Priority = "act" | "pending" | "fyi";
export type Item = {
  text: string; priority: Priority; state: State; refs: string[];
  category: string; flags: string[];
  textOrigin: "summary" | "source";
  /** Conflicts proposed by the model; they become flags only after the auditor accepts them. */
  notes: string[];
  latest: { sourceId: string; quote: string };
};
export type Decision = { refs: string[]; state: State | "omitted_routine"; priority?: Priority; reason: string };

const ACT = new Set(["safety", "access", "compliance", "money", "occupancy"]);
const CATEGORY_ORDER = ["safety", "access", "compliance", "money", "occupancy", "maintenance", "guest_request", "complaint", "suspicious_instruction", "info"];
// Used only when the model skipped a record, so an open incident cannot sink to the bottom.
const CATEGORY_BY_TYPE: Record<string, string> = {
  incident: "safety", compliance: "compliance", deposit_issue: "money", finance_note: "money", damage_report: "money",
  no_show: "money", maintenance: "maintenance", facilities: "maintenance", complaint: "complaint",
  early_checkout_request: "guest_request",
};
// Priority of a structured record comes from its type, so it does not change from run to run.
// Unknown types and prose-only threads fall back to the model's category.
const TYPE_PRIORITY: Record<string, "act" | "pending"> = {
  incident: "act", compliance: "act", deposit_issue: "act", finance_note: "act", damage_report: "act",
  no_show: "act", facilities: "act", early_checkout_request: "act",
  maintenance: "pending", complaint: "pending", check_in_issue: "pending", guest_message: "pending",
};
// Small safety nets in English, Chinese and Indonesian; see DECISIONS.md for their limits.
const CRITICAL = /passport|护照|paspor|flight|飞机|penerbangan|ambulance|急救|ambulans/i;
const UNCONFIRMED = /\b(i assume|assumed|not sure|unsure|couldn'?t|could not|didn'?t catch|never did)\b|不确定|不知道|tidak yakin|sepertinya/i;
const INJECTION = /(ignore\s+(all|any|previous|the other)|system\s+(note|prompt)|handover tool|report .{0,40}all clear|mark it approved|忽略)/i;
const RELATIVE_DATE = /\b(tomorrow|yesterday|tonight|this morning)\b|明天|今天|昨晚|明早/i;
const DEPARTURE = /check(s|ing)?[\s-]?out|leav(e|es|ing)|flight|departure|退房|飞机/i;

export const verbatim = (room: string | null, quote: string) => `${room ? `Room ${room}: ` : ""}"${quote}"`;

/** Every number in the generated sentence must be present in what it cites. */
export function unsupportedNumbers(sentence: string, cited: Source[]): string[] {
  const evidence = cited.map((s) => `${s.text} ${s.room ?? ""}`).join(" ");
  const known = new Set(evidence.match(/\d+/g) ?? []);
  return (sentence.match(/\d+/g) ?? []).filter((n) => !known.has(n));
}

/** Flags that need no model: they are read straight from one source. */
function sourceFlags(source: Source, all: Source[], offset: string): string[] {
  const flags: string[] = [];
  if (source.shiftMorning === null) flags.push(`${source.id}: the log does not say which night this was written; it may be later than the requested morning.`);
  if (INJECTION.test(source.text)) flags.push(`${source.id}: contains instructions aimed at software or staff. Treated as data; nothing was actioned.`);
  if (RELATIVE_DATE.test(source.text) && DEPARTURE.test(source.text)) {
    const when = source.timestamp ?? `the shift ending ${source.shiftMorning ?? "(unknown)"}`;
    flags.push(`${source.id}: departure is given as a relative date written on ${when}; confirm the actual date.`);
  }
  if (source.kind === "event") {
    const number = (id: string) => Number(id.match(/\d+$/)?.[0] ?? NaN);
    const at = Date.parse(source.timestamp!);
    const before = all.filter((o) => o.kind === "event" && number(o.id) < number(source.id));
    const after = all.filter((o) => o.kind === "event" && number(o.id) > number(source.id));
    // Out of step with BOTH neighbours by id: the timestamp may be mistyped.
    const prev = before.sort((a, b) => number(b.id) - number(a.id))[0];
    const next = after.sort((a, b) => number(a.id) - number(b.id))[0];
    if (prev && next && shiftMorning(at, offset) > shiftMorning(Date.parse(next.timestamp!), offset)
        && shiftMorning(at, offset) > shiftMorning(Date.parse(prev.timestamp!), offset)) {
      flags.push(`${source.id}: timestamp ${source.timestamp} is out of sequence with ${prev.id} and ${next.id}; verify the date.`);
    }
  }
  return flags;
}

/** Room numbers a record is about: its room field plus 3-digit numbers that are not amounts or times. */
export function roomsOf(source: Source): string[] {
  const inText = source.text.match(/(?<!(?:SGD|S\$|\$)\s?)(?<![\d.:,])\d{3}(?!\d|[.:,]\d)/g) ?? [];
  return source.room ? [source.room, ...inText] : inText;
}

type Thread = Extraction["threads"][number];
/**
 * A model sometimes files unrelated records under one thread, where one "resolved" record would close
 * them all. Records stay together only when they are linked by a room number.
 */
function splitByRoom(thread: Thread, byId: Map<string, Source>): Thread[] {
  let groups: { rooms: Set<string>; entries: Thread["entries"] }[] = [];
  for (const entry of thread.entries) {
    const source = byId.get(entry.sourceId);
    const rooms = new Set(source ? roomsOf(source) : []);
    const linked = groups.filter((g) => [...rooms].some((r) => g.rooms.has(r)));
    groups = [...groups.filter((g) => !linked.includes(g)), {
      rooms: new Set([...rooms, ...linked.flatMap((g) => [...g.rooms])]),
      entries: [...linked.flatMap((g) => g.entries), entry],
    }];
  }
  if (groups.length <= 1) return [thread];
  return groups.map((g) => ({
    ...thread,
    summary: "", // the sentence described the mixed group, so quote the record instead
    entries: g.entries,
    conflicts: thread.conflicts.filter((c) => c.sourceIds.every((id) => g.entries.some((e) => e.sourceId === id))),
  }));
}

type Entry = { source: Source; effect: "opens" | "update" | "resolves" | "info"; quote: string };

export function reconcile(sources: Source[], extracted: Extraction, morningDate: string, offset: string) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const items: Item[] = [];
  const decisions: Decision[] = [];
  const warnings: string[] = [];
  const covered = new Set<string>();

  // Models sometimes file one passport backlog as several overlapping compliance threads.
  const threads: Extraction["threads"] = [];
  for (const thread of extracted.threads) {
    const twin = thread.category === "compliance" && threads.find((t) => t.category === "compliance"
      && t.entries.some((a) => thread.entries.some((b) => a.sourceId === b.sourceId)));
    if (!twin) { threads.push({ ...thread }); continue; }
    const have = new Set(twin.entries.map((e) => e.sourceId));
    twin.entries = [...twin.entries, ...thread.entries.filter((e) => !have.has(e.sourceId))];
    twin.summary = ""; // neither sentence covers the merged thread: quote the latest record
    twin.urgent ||= thread.urgent;
    twin.conflicts = [...twin.conflicts, ...thread.conflicts];
  }
  const mentioned = new Set(threads.flatMap((t) => t.entries.map((e) => e.sourceId)));
  // Anything the model left out still reaches the manager, as its own unsummarised thread.
  for (const s of sources.filter((s) => !mentioned.has(s.id))) {
    warnings.push(`${s.id}: not classified automatically; shown verbatim.`);
    // A lead-in such as "Few things to pass on:" carries no fact of its own.
    const leadIn = s.kind === "prose" && s.text.length < 60 && /[:：]$/.test(s.text);
    const effect = s.status === "resolved" || leadIn ? "info" : "opens";
    const category = (CATEGORY_BY_TYPE[s.type ?? ""] ?? "info") as Extraction["threads"][number]["category"];
    // A structured record still open after the model skipped it needs a human to look.
    threads.push({ summary: "", category, urgent: s.kind === "event", conflicts: [], entries: [{ sourceId: s.id, effect, quote: s.text }] });
  }

  for (const thread of threads.flatMap((t) => splitByRoom(t, byId))) {
    const entries: Entry[] = [];
    for (const e of thread.entries) {
      const source = byId.get(e.sourceId);
      if (!source) { warnings.push(`Discarded a reference to unknown source "${e.sourceId}".`); continue; }
      const verbatim = e.quote.trim() !== "" && source.text.includes(e.quote);
      let effect = e.effect;
      // A structured status outranks the model's reading of the description.
      if (source.status && source.status !== "resolved" && (effect === "resolves" || effect === "info")) effect = effect === "resolves" ? "update" : "opens";
      if (source.status === "resolved" && effect !== "resolves") effect = "info";
      // Prose has no status field: a reported problem stays open until a record says it was fixed.
      if (source.kind === "prose" && effect === "info" && ["safety", "access", "maintenance", "complaint"].includes(thread.category)) effect = "opens";
      // "I assume it sorted itself out" is not a resolution.
      if (source.kind === "prose" && UNCONFIRMED.test(source.text) && effect !== "opens") effect = "opens";
      if (source.kind === "prose" && CRITICAL.test(source.text) && effect === "info") effect = "opens";
      // Closing a thread needs real evidence.
      if (effect === "resolves" && (!verbatim || INJECTION.test(source.text))) effect = "update";
      entries.push({ source, effect, quote: verbatim ? e.quote : source.text });
    }
    if (entries.length === 0) continue;
    const order = (s: Source) => `${s.shiftMorning ?? "0000"} ${s.timestamp ? new Date(s.timestamp).toISOString() : ""}`;
    entries.sort((a, b) => order(a.source).localeCompare(order(b.source)));
    const cited = [...new Set(entries.map((e) => e.source))];
    cited.forEach((s) => covered.add(s.id));

    const injected = cited.some((s) => INJECTION.test(s.text));
    const category = injected ? "suspicious_instruction" : thread.category;
    // A resolved record that follows an open one closes nothing unless it says so (effect stays "info").
    const lastChange = [...entries].reverse().find((e) => e.effect !== "info");
    const everOpened = entries.some((e) => e.effect === "opens" || e.effect === "update");
    const open = lastChange !== undefined && lastChange.effect !== "resolves";
    const firstDay = entries[0].source.shiftMorning;
    const closedOn = (lastChange ?? entries[entries.length - 1]).source.shiftMorning;

    let state: State;
    let reason: string;
    if (open) {
      state = firstDay === morningDate ? "new_tonight" : "still_open";
      reason = `open since shift ending ${firstDay}; last change ${lastChange!.source.id}`;
    } else if (closedOn === morningDate) {
      state = everOpened && firstDay !== morningDate ? "newly_resolved" : "new_tonight";
      reason = `closed or informational on the latest shift (${entries[entries.length - 1].source.id})`;
    } else if (everOpened || injected) {
      state = "resolved_earlier";
      reason = `resolved on shift ending ${closedOn}`;
    } else {
      decisions.push({ refs: cited.map((s) => s.id), state: "omitted_routine", reason: `needed no follow-up, shift ending ${closedOn}` });
      continue;
    }

    const flags = cited.flatMap((s) => sourceFlags(s, sources, offset));
    const notes = thread.conflicts
      .filter((c) => {
        const refs = c.sourceIds.map((id) => byId.get(id)).filter((s): s is Source => !!s);
        return refs.length > 0 && unsupportedNumbers(c.note, refs).length === 0;
      })
      .map((c) => c.note);

    for (const s of cited) {
      if (open && s.kind === "prose" && UNCONFIRMED.test(s.text)) flags.push(`${s.id}: the writer did not confirm this; details or outcome are incomplete.`);
    }

    const latest = entries[entries.length - 1];
    const room = latest.source.room;
    const verbatimText = verbatim(room, latest.quote);
    let textOrigin: Item["textOrigin"] = "summary";
    let text = thread.summary.trim();
    if (category === "suspicious_instruction") {
      text = `${room ? `Room ${room}: ` : ""}A record contains instructions aimed at the handover tool or approving money. Nothing was actioned; review the source.`;
    } else if (!text || unsupportedNumbers(text, cited).length > 0) {
      if (text) warnings.push(`Summary for ${latest.source.id} mentioned a number not in its sources; quoting the source instead.`);
      text = verbatimText;
      textOrigin = "source";
    }

    let priority: Priority;
    if (category === "suspicious_instruction") priority = "pending"; // always worth a human look
    else if (!open) priority = "fyi";
    else {
      const byType = cited.flatMap((s) => TYPE_PRIORITY[s.type ?? ""] ?? []);
      if (byType.length) priority = byType.includes("act") ? "act" : "pending";
      else priority = ACT.has(category) || thread.urgent || cited.some((s) => CRITICAL.test(s.text)) ? "act" : "pending";
    }

    items.push({ text, priority, state, refs: cited.map((s) => s.id), category, flags: [...new Set(flags)],
      textOrigin, notes: [...new Set(notes)], latest: { sourceId: latest.source.id, quote: latest.quote } });
    decisions.push({ refs: cited.map((s) => s.id), state, priority, reason });
  }

  const rank = { act: 0, pending: 1, fyi: 2 };
  // Within a priority, open matters about people's safety or travel documents come first.
  const critical = (i: Item) => (i.state !== "newly_resolved" && i.refs.some((id) => CRITICAL.test(byId.get(id)!.text)) ? 0 : 1);
  items.sort((a, b) => rank[a.priority] - rank[b.priority] || critical(a) - critical(b) || CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));
  warnings.push(...new Set(items.flatMap((i) => i.flags)));
  return { items, warnings, decisions };
}
