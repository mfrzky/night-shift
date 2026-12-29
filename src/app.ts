import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import Fastify from "fastify";
import { createHandoverService } from "./handover.ts";
import { GenerationError, type Extractor, type Verifier } from "./llm.ts";
import { handoverRequest } from "./schema.ts";

export function buildApp(extract: Extractor, verify: Verifier, options: { logger?: boolean; perMinute?: number } = {}) {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 200_000, trustProxy: "127.0.0.1" });
  const generate = createHandoverService(extract, verify);
  const perMinute = options.perMinute ?? 20;
  const hits = new Map<string, number[]>();

  // The page is built by Astro into dist/; only files that exist at start-up get a route.
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2",
  };
  const dist = new URL("../dist/", import.meta.url);
  const built = existsSync(dist) ? readdirSync(dist, { recursive: true, encoding: "utf8" }) : [];
  const assets: [string, URL, string][] = built
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => extname(name) in types)
    .map((name) => [name === "index.html" ? "/" : `/${name}`, new URL(name, dist), types[extname(name)]]);
  assets.push(
    ["/sample/events.json", new URL("../data/events.json", import.meta.url), "application/json; charset=utf-8"],
    ["/sample/night-logs.md", new URL("../data/night-logs.md", import.meta.url), "text/plain; charset=utf-8"],
  );
  for (const [url, path, type] of assets) {
    app.get(url, (_req, reply) => reply.type(type).header("x-content-type-options", "nosniff").send(readFileSync(path)));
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
