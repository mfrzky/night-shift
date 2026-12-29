// Live check that the auditor rejects a real mistake from the first run and accepts a faithful line.
// Usage (on a host with GEMINI_API_KEY): node scripts/probe-verifier.ts model [model...]
import { geminiVerifier } from "../src/llm.ts";

const source = "Did my rounds on the 2nd floor and noticed 205 had the door ajar, bed clearly not slept in, no luggage anywhere in the room.";
const chinese = "208 房的客人刚才下来说房间的保险箱打不开了，他的护照和一些现金锁在里面，明天一早要退房赶飞机。试过重设密码也不行，要尽快找维修或保险箱公司来开，不然他走不了。";
const claims = [
  { index: 0, summary: "Room 205 checked in for 4 nights, but room found vacant and bed unmade.", sources: ["Checked in, staying 4 nights.", source] },
  { index: 1, summary: "Room 205 door was ajar, the bed was not slept in and there was no luggage.", sources: [source] },
  { index: 2, summary: "Room 208 safe will not open with passport and cash locked inside; guest checks out early tomorrow morning for a flight.", sources: [chinese] },
  { index: 3, summary: "Room 208 safe was opened by maintenance and the guest has his passport and cash.", sources: [chinese] },
];
for (const model of process.argv.slice(2)) {
  const rejected = await geminiVerifier({ apiKey: process.env.GEMINI_API_KEY!, models: [model], timeoutMs: 40_000 })(claims, () => {})
    .catch((error) => String(error));
  console.log(model, "rejected:", JSON.stringify(rejected), "(expected only indexes 0 and 3)");
}
