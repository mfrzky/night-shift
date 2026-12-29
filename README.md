# Night-shift handover

Turns a week of front-desk records (structured events plus free-text night logs) into an action-first
handover for the morning manager, with the source text behind every item.

- Browser: http://103.191.63.87/
- API: `POST http://103.191.63.87/handover`

```sh
curl -s https://raw.githubusercontent.com/mfrzky/night-shift/main/data/sample-request-2026-05-30.json \
  | curl -sS -X POST http://103.191.63.87/handover -H 'content-type: application/json' --data-binary @-
```

A request usually takes 10-30 s (free model tier); an identical repeat is served from cache.

## Run locally

Node 22.18 or newer (the server runs 24). The server code runs without a build; the page is built by Astro.

```sh
npm ci
npm run build                  # page: web/ -> dist/
GEMINI_API_KEY=... npm start   # http://127.0.0.1:3000
npm test                       # no key or network needed
npm run typecheck
```

Optional: `GEMINI_MODELS` (comma-separated, tried in order), `LLM_TIMEOUT_MS`, `PORT`.

See [DECISIONS.md](DECISIONS.md) for design, verification and limits, and [AGENTS.md](AGENTS.md) for working rules.
