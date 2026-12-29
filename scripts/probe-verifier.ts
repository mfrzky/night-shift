// Live check that the auditor rejects a real mistake from the first run and accepts a faithful line.
// Usage (on a host with GEMINI_API_KEY): node scripts/probe-verifier.ts model [model...]
import { geminiVerifier } from "../src/llm.ts";

const source = "Did my rounds on the 2nd floor and noticed 205 had the door ajar, bed clearly not slept in, no luggage anywhere in the room.";
const claims = [
  { index: 0, summary: "Room 205 checked in for 4 nights, but room found vacant and bed unmade.", sources: ["Checked in, staying 4 nights.", source] },
  { index: 1, summary: "Room 205 door was ajar, the bed was not slept in and there was no luggage.", sources: [source] },
];
for (const model of process.argv.slice(2)) {
  const rejected = await geminiVerifier({ apiKey: process.env.GEMINI_API_KEY!, models: [model], timeoutMs: 40_000 })(claims, () => {})
    .catch((error) => String(error));
  console.log(model, "rejected:", JSON.stringify(rejected), "(expected only index 0)");
}
