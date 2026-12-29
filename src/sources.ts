// Turns both input formats into "sources": verbatim pieces of the input that items can cite.
// Prose is split by code, not by a model, so an excerpt can never differ from what was written.
import type { HandoverRequest } from "./schema.ts";
import { cutoffFor, shiftMorning } from "./time.ts";

export type Source = {
  id: string;
  kind: "event" | "prose";
  text: string;
  shiftMorning: string | null; // null: the log did not say which night this was
  timestamp: string | null;
  room: string | null;
  guest: string | null;
  type: string | null;
  status: string | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Reads the morning date out of a heading such as "Night of Wed 27 May → morning Thu 28 May". */
export function headingMorning(heading: string, requested: string): string | null {
  const iso = heading.match(/\d{4}-\d{2}-\d{2}/g);
  if (iso) return iso[iso.length - 1];
  const match = heading.match(/morning\D{0,12}?(\d{1,2})\s+([A-Za-z]{3,})/i);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase());
  if (month < 0) return null;
  let year = Number(requested.slice(0, 4));
  // A December log read in January belongs to the previous year.
  if (month - (Number(requested.slice(5, 7)) - 1) > 6) year -= 1;
  return `${year}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

export function splitProse(prose: string, requested: string): Source[] {
  const sources: Source[] = [];
  let morning: string | null = null;
  let block: string[] = [];
  let index = 0;
  const flush = () => {
    const text = block.join("\n").trim();
    block = [];
    if (!text) return;
    index += 1;
    sources.push({
      id: `log_${morning ?? "undated"}_${String(index).padStart(2, "0")}`,
      kind: "prose", text, shiftMorning: morning,
      timestamp: null, room: null, guest: null, type: null, status: null,
    });
  };
  for (const line of prose.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*##+\s/.test(line)) {
      flush();
      morning = headingMorning(line, requested);
      index = 0;
    } else if (/^\s*(#|>)/.test(line) || /^\s*(-{3,})?\s*$/.test(line)) {
      flush(); // document title, editor's note, rule or blank line
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      flush();
      block.push(line.replace(/^\s*([-*]|\d+\.)\s+/, ""));
    } else {
      block.push(line);
    }
  }
  flush();
  return sources;
}

/** Every source up to the requested morning's 07:00, oldest first. */
export function collectSources(request: HandoverRequest): { sources: Source[]; excluded: number } {
  const { timezone } = request.hotel;
  const cutoff = cutoffFor(request.morningDate, timezone);
  const events: Source[] = request.events
    .filter((e) => Date.parse(e.timestamp) <= cutoff)
    .map((e) => ({
      id: e.id, kind: "event", text: e.description,
      shiftMorning: shiftMorning(Date.parse(e.timestamp), timezone),
      timestamp: e.timestamp, room: e.room, guest: e.guest, type: e.type, status: e.status,
    }));
  const allProse = splitProse(request.proseText, request.morningDate);
  const prose = allProse.filter((s) => s.shiftMorning === null || s.shiftMorning <= request.morningDate);
  const excluded = request.events.length - events.length + (allProse.length - prose.length);
  const order = (s: Source) => `${s.shiftMorning ?? "0000"} ${s.timestamp ? new Date(s.timestamp).toISOString() : ""}`;
  return { sources: [...events, ...prose].sort((a, b) => order(a).localeCompare(order(b))), excluded };
}
