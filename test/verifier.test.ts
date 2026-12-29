import assert from "node:assert/strict";
import { test } from "node:test";
import { geminiVerifier } from "../src/llm.ts";

test("only non-Latin sources are translated before judging, and the verdicts still decide", async () => {
  const real = globalThis.fetch;
  const calls: { translated: boolean; indexes: number[] }[] = [];
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const prompt = JSON.stringify(body);
    const indexes = [...prompt.matchAll(/\\"index\\":(\d)/g)].map((m) => Number(m[1]));
    calls.push({ translated: prompt.includes("literal English translation"), indexes });
    const results = indexes.map((index) => ({ index, english: "", unsupported: index === 1 ? "opened" : "", supported: index !== 1 }));
    return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ results }) }] } }] }));
  }) as typeof fetch;
  try {
    const rejected = await geminiVerifier({ apiKey: "test", models: ["m"], timeoutMs: 1000 })(
      [{ index: 0, summary: "Door open.", sources: ["The door — café side — was ajar."] },
        { index: 1, summary: "Safe opened.", sources: ["保险箱打不开"] }], () => {});
    assert.deepEqual(rejected, [{ index: 1, unsupported: "opened" }]);
    assert.deepEqual(calls.sort((a, b) => a.indexes[0] - b.indexes[0]), [{ translated: false, indexes: [0] }, { translated: true, indexes: [1] }]);
  } finally {
    globalThis.fetch = real;
  }
});
