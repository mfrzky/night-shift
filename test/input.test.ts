import assert from "node:assert/strict";
import { test } from "node:test";
import { buildInput } from "../web/scripts/input.ts";

const sample = { events: JSON.stringify({ hotel: { id: "lumen" }, events: [{ id: "s1" }] }), log: "sample log" };

test("without files the sample week is used", () => {
  const input = buildInput(null, null, sample);
  assert.equal(input.proseText, "sample log");
  assert.equal((input.events as unknown[]).length, 1);
});

test("one uploaded file is never topped up with sample data", () => {
  const onlyEvents = buildInput(JSON.stringify({ hotel: { id: "other" }, events: [] }), null, sample);
  assert.equal(onlyEvents.proseText, "");
  const onlyLog = buildInput(null, "my log", sample);
  assert.deepEqual(onlyLog.events, []);
  assert.deepEqual(onlyLog.hotel, { id: "uploaded", name: "Uploaded records", timezone: "+08:00" });
  assert.equal(onlyLog.notes.length, 2);
});
