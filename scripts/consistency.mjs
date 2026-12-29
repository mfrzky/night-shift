// Sends the same facts several times (hotel name varied to skip the cache) and compares what matters:
// for each source that needs attention, its priority and state.
// Usage: node scripts/consistency.mjs http://host 2026-05-30 3
import { readFileSync } from "node:fs";
const [base, morningDate, runs = "3"] = process.argv.slice(2);
const data = JSON.parse(readFileSync("data/events.json", "utf8"));
const proseText = readFileSync("data/night-logs.md", "utf8");
const table = new Map();
for (let run = 0; run < Number(runs); run++) {
  const hotel = { ...data.hotel, name: `${data.hotel.name} #${Date.now()}` };
  const started = Date.now();
  const response = await fetch(`${base}/handover`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ hotel, events: data.events, proseText, morningDate }),
  });
  const body = await response.json();
  console.log(`run ${run + 1}: HTTP ${response.status} ${body.model} ${((Date.now() - started) / 1000).toFixed(1)}s items=${body.items?.length} quoted=${body.items?.filter((i) => i.textOrigin === "source").length}`);
  for (const item of body.items ?? []) {
    for (const ref of item.refs) {
      const row = table.get(ref) ?? [];
      row[run] = [...(row[run]?.split("+") ?? []), `${item.priority}/${item.state}`].sort().join("+");
      table.set(ref, row);
    }
  }
}
let stable = 0;
for (const [ref, row] of [...table].sort()) {
  const same = row.length === Number(runs) && new Set(row).size === 1 && row.every(Boolean);
  if (same) stable++;
  else console.log("differs", ref, [...row].map((v) => v ?? "-").join(" | "));
}
console.log(`${stable}/${table.size} sources identical in priority and state across ${runs} runs`);
