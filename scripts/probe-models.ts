// Usage (on a host with GEMINI_API_KEY): node scripts/probe-models.ts model [model...]
import { readFileSync } from "node:fs";
import { geminiExtractor } from "../src/llm.ts";
import { handoverRequest } from "../src/schema.ts";
import { collectSources } from "../src/sources.ts";

const data = JSON.parse(readFileSync("data/events.json", "utf8"));
const proseText = readFileSync("data/night-logs.md", "utf8");
const { sources } = collectSources(handoverRequest.parse({ hotel: data.hotel, events: data.events, proseText, morningDate: "2026-05-30" }));
await Promise.all(process.argv.slice(2).map(async (model) => {
  const extract = geminiExtractor({ apiKey: process.env.GEMINI_API_KEY!, models: [model], timeoutMs: 120_000 });
  let seen = "";
  try {
    const { data: out } = await extract(sources, (a) => { seen = `${a.ms}ms ${a.error ?? "ok"}`; });
    console.log(model, seen, `threads=${out.threads.length}`);
  } catch {
    console.log(model, seen);
  }
}));
