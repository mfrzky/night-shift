import { createHash } from "node:crypto";
import type { Attempt, Extractor, Verifier } from "./llm.ts";
import { reconcile, verbatim, type Decision, type Item } from "./reconcile.ts";
import type { HandoverRequest } from "./schema.ts";
import { collectSources } from "./sources.ts";

export type Handover = {
  morningDate: string;
  items: Item[];
  sources: Record<string, { text: string; kind: string; shiftMorning: string | null; timestamp: string | null }>;
  warnings: string[];
  /** Sources that needed no follow-up: listed so nothing disappears silently. */
  noFollowUp: string[];
  model: string | null;
};
export type Log = (event: string, detail: Record<string, unknown>) => void;

export function createHandoverService(extract: Extractor, verify: Verifier, cacheSize = 50) {
  // Identical input gives identical output, and repeats do not spend model quota.
  const cache = new Map<string, Handover>();

  return async function generate(request: HandoverRequest, log: Log): Promise<Handover> {
    const { morningDate, hotel } = request;
    const { sources, excluded } = collectSources(request);
    log("sources", { included: sources.map((s) => s.id), excludedAfterCutoff: excluded });
    const empty: Handover = { morningDate, items: [], sources: {}, warnings: [], noFollowUp: [], model: null };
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

    // Second pass: a summary that says more than its sources is replaced by the source's own words.
    const byId = new Map(sources.map((s) => [s.id, s]));
    const claims = items.flatMap((item, index) => item.textOrigin === "summary" && item.category !== "suspicious_instruction"
      ? [{ index, summary: item.text, sources: item.refs.map((id) => byId.get(id)!.text) }]
      : []);
    let unsupported: number[] = [];
    let verified = true;
    try {
      unsupported = await verify(claims, (a) => log("verify_attempt", a));
    } catch (error) {
      log("verify_failed", { error: String(error) });
      verified = false;
      unsupported = claims.map((c) => c.index);
      warnings.unshift("Summaries could not be checked, so source text is quoted instead.");
    }
    for (const index of unsupported) {
      const item = items[index];
      if (!item) continue;
      log("summary_rejected", { refs: item.refs, summary: item.text });
      item.text = verbatim(byId.get(item.latest.sourceId)!.room, item.latest.quote);
      item.textOrigin = "source";
    }

    if (!sources.some((s) => s.shiftMorning === morningDate)) {
      warnings.unshift(`Nothing was recorded for the shift ending ${morningDate}; verify the feed. Items below are carried over.`);
    }
    const cited = new Set(items.flatMap((i) => i.refs));
    const noFollowUp = sources.filter((s) => !cited.has(s.id)).map((s) => s.id);
    const result: Handover = {
      morningDate, items, warnings, model, noFollowUp,
      sources: Object.fromEntries(sources.map((s) =>
        [s.id, { text: s.text, kind: s.kind, shiftMorning: s.shiftMorning, timestamp: s.timestamp }])),
    };
    if (!verified || warnings.some((w) => w.includes("not classified"))) return result; // do not freeze a degraded answer
    cache.set(key, result);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
    return result;
  };
}
