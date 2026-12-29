import assert from "node:assert/strict";
import { test } from "node:test";
import { plainMessage, roomsIn, sourceLabel } from "../web/scripts/plain.ts";

const sources = {
  evt_0014: { text: "x", timestamp: "2026-05-30T00:45:00+08:00", shiftMorning: "2026-05-30" },
  "log_2026-05-28_10": { text: "y", timestamp: null, shiftMorning: "2026-05-28" },
};

test("ids become the time or night they were written", () => {
  assert.equal(sourceLabel("evt_0014", sources.evt_0014), "30 May, 00:45");
  assert.equal(sourceLabel("log_2026-05-28_10", sources["log_2026-05-28_10"]), "Night log 27 May, note 10");
});

test("warnings lose ids and machine formats but keep their meaning", () => {
  const relative = "evt_0014: departure is given as a relative date written on 2026-05-30T00:45:00+08:00; confirm the actual date.";
  assert.equal(plainMessage(relative, sources), "30 May, 00:45: the check-out date is unclear. Please confirm it.");
  const conflict = "Possible conflict (evt_0014, log_2026-05-28_10): log_2026-05-28_10 disagrees.";
  assert.equal(plainMessage(conflict, sources), "Records may disagree: Night log 27 May, note 10 disagrees.");
  assert.equal(plainMessage("No input received; verify the feed.", sources), "No input received; verify the feed.");
});

test("rooms are read from a line without picking up amounts or times", () => {
  assert.deepEqual(roomsIn("Rooms 204, 207. Charge SGD 500 at 05:30 for 204."), ["204", "207"]);
});
