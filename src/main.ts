import { buildApp } from "./app.ts";
import { geminiExtractor } from "./llm.ts";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
const models = (process.env.GEMINI_MODELS ?? "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash").split(",");
const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 40_000);

const app = buildApp(geminiExtractor(apiKey, models, timeoutMs), { logger: true });
app.server.requestTimeout = 180_000;
await app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? 3000) });
