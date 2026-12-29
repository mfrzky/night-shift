import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { handoverRequest } from "../src/schema.ts";
import { collectSources } from "../src/sources.ts";
import { shiftMorning } from "../src/time.ts";

const data = JSON.parse(readFileSync("data/events.json", "utf8"));
const proseText = readFileSync("data/night-logs.md", "utf8");
const request = (morningDate: string) =>
  handoverRequest.parse({ hotel: data.hotel, events: data.events, proseText, morningDate });

test("a shift spanning midnight ends on one morning", () => {
  assert.equal(shiftMorning(Date.parse("2026-05-25T23:14:00+08:00"), "+08:00"), "2026-05-26");
  assert.equal(shiftMorning(Date.parse("2026-05-26T07:00:00+08:00"), "+08:00"), "2026-05-26");
  assert.equal(shiftMorning(Date.parse("2026-05-26T07:01:00+08:00"), "+08:00"), "2026-05-27");
});

test("morning of 29 May excludes later events but keeps the earlier prose night", () => {
  const ids = collectSources(request("2026-05-29")).sources.map((s) => s.id);
  assert.ok(ids.includes("evt_0017"));
  assert.ok(!ids.includes("evt_0014"), "evt_0014 is stamped 30 May");
  assert.ok(!ids.includes("evt_0018"));
  assert.ok(ids.some((id) => id.startsWith("log_2026-05-28")));
});

test("prose excerpts are verbatim and the Chinese entries survive", () => {
  const prose = collectSources(request("2026-05-30")).sources.filter((s) => s.kind === "prose");
  for (const s of prose) assert.ok(proseText.replace(/\r\n/g, "\n").includes(s.text));
  assert.ok(prose.some((s) => s.text.includes("保险箱")));
});

test("invalid dates and field types are rejected", () => {
  const base = { hotel: data.hotel, events: [], proseText: "", morningDate: "2026-05-30" };
  assert.ok(!handoverRequest.safeParse({ ...base, morningDate: "2026-02-30" }).success);
  assert.ok(!handoverRequest.safeParse({ ...base, events: "none" }).success);
  assert.ok(!handoverRequest.safeParse({ ...base, events: [{ ...data.events[0], timestamp: "yesterday" }] }).success);
});
