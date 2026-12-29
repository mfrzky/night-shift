import { createHash } from "node:crypto";
import type { Attempt, Extractor } from "./llm.ts";
import { reconcile, type Decision, type Item } from "./reconcile.ts";
import type { HandoverRequest } from "./schema.ts";
import { collectSources } from "./sources.ts";

export type Handover = {
  morningDate: string;
  items: Item[];
  sources: Record<string, { text: string; kind: string; shiftMorning: string | null; timestamp: string | null }>;
  warnings: string[];
  model: string | null;
};
export type Log = (event: string, detail: Record<string, unknown>) => void;

export function createHandoverService(extract: Extractor, cacheSize = 50) {
  // Identical input gives identical output, and repeats do not spend model quota.
  const cache = new Map<string, Handover>();

  return async function generate(request: HandoverRequest, log: Log): Promise<Handover> {
    const { morningDate, hotel } = request;
    const { sources, excluded } = collectSources(request);
    log("sources", { included: sources.map((s) => s.id), excludedAfterCutoff: excluded });
    const empty: Handover = { morningDate, items: [], sources: {}, warnings: [], model: null };
    if (sources.length === 0) {
      const warning = excluded > 0
        ? `All input is later than 07:00 on ${morningDate}; verify the date and the feed.`
        : "No input received; verify the feed.";
      return { ...empty, warnings: [warning] };
    }

    const key = createHash("sha256").update(JSON.stringify(request)).digest("hex");
    const hit = cache.get(key);
    if (hit) { log("cache_hit", { key: key.slice(0, 12) }); return hit; }

    const attempts: Attempt[] = [];
    const { data, model } = await extract(sources, (a) => { attempts.push(a); log("llm_attempt", a); });
    log("llm_threads", { model, threads: data.threads.map((t) => ({ category: t.category, entries: t.entries.map((e) => `${e.sourceId}:${e.effect}`) })) });
    const { items, warnings, decisions } = reconcile(sources, data, morningDate, hotel.timezone);
    decisions.forEach((d: Decision) => log("decision", d));

    if (!sources.some((s) => s.shiftMorning === morningDate)) {
      warnings.unshift(`Nothing was recorded for the shift ending ${morningDate}; verify the feed. Items below are carried over.`);
    }
    const cited = new Set(items.flatMap((i) => i.refs));
    const result: Handover = {
      morningDate, items, warnings, model,
      sources: Object.fromEntries(sources.filter((s) => cited.has(s.id)).map((s) =>
        [s.id, { text: s.text, kind: s.kind, shiftMorning: s.shiftMorning, timestamp: s.timestamp }])),
    };
    cache.set(key, result);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
    return result;
  };
}
