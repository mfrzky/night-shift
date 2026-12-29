import { defineConfig } from "astro/config";

// Static output only: Fastify serves dist/, so the page and the API share one origin.
export default defineConfig({ srcDir: "./web", outDir: "./dist", publicDir: "./web/static", devToolbar: { enabled: false } });
