import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { createHandoverService } from "./handover.ts";
import { GenerationError, type Extractor, type Verifier } from "./llm.ts";
import { handoverRequest } from "./schema.ts";

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

export function buildApp(extract: Extractor, verify: Verifier, options: { logger?: boolean; perMinute?: number } = {}) {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 200_000, trustProxy: "127.0.0.1" });
  const generate = createHandoverService(extract, verify);
  const perMinute = options.perMinute ?? 20;
  const hits = new Map<string, number[]>();

  const assets: Record<string, [string, string]> = {
    "/": ["public/index.html", "text/html; charset=utf-8"],
    "/app.js": ["public/app.js", "text/javascript; charset=utf-8"],
    "/sample/events.json": ["data/events.json", "application/json; charset=utf-8"],
    "/sample/night-logs.md": ["data/night-logs.md", "text/plain; charset=utf-8"],
  };
  for (const [url, [path, type]] of Object.entries(assets)) {
    app.get(url, (_req, reply) => reply.type(type).header("x-content-type-options", "nosniff").send(file(path)));
  }

  app.post("/handover", async (req, reply) => {
    const now = Date.now();
    const recent = (hits.get(req.ip) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= perMinute) return reply.code(429).send({ error: "Too many requests; try again in a minute.", requestId: req.id });
    hits.set(req.ip, [...recent, now]);

    const parsed = handoverRequest.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".")}: ${i.message}`);
      req.log.warn({ details }, "invalid_request");
      return reply.code(400).send({ error: "Invalid request", details, requestId: req.id });
    }
    const log = req.log.child({ hotel: parsed.data.hotel.id, morningDate: parsed.data.morningDate });
    try {
      const result = await generate(parsed.data, (event, detail) => log.info(detail, event));
      return { ...result, requestId: req.id };
    } catch (error) {
      const unavailable = error instanceof GenerationError;
      log.error({ err: error }, "generation_failed");
      return reply.code(unavailable ? 503 : 500).send({ error: "Handover could not be generated. This is NOT an all-clear.", requestId: req.id });
    }
  });
  return app;
}
