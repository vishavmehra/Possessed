# Spirit Router (Cloudflare Worker)

The only place cloud AI keys live. Routes: `POST /identify /speak /fuse /script /ask`, `POST|GET /whispers`, `GET /health`,
`/arena/*` (Haunted Arena Durable Object). With no key set every AI route answers from the labelled offline spirit
(`x-spirit-mode: offline`), so the app still works.

## Keys (secrets, never committed, never in the browser)

You need **one** of these for live AI. Either alone is enough; with both, the router picks per task and falls through on failure.

| Secret | Provider | Used for |
|---|---|---|
| `ANTHROPIC_API_KEY` | Claude (`claude-sonnet-5-5`, `claude-haiku-5-5`) | everything, including `/identify` with an image |
| `GEMINI_API_KEY` | Gemini | everything, including `/identify` with an image |
| `WHISPERS_READ_TOKEN` | none (your own random string) | bearer token for `GET /whispers`; required when `ENVIRONMENT=production` |

Nothing else is needed: no database, no Supabase. Cache, rate limit and whispers use per-isolate memory unless the optional
`SPIRIT_KV` binding is added; Arena rooms use a SQLite-backed Durable Object that `wrangler.toml` already declares.

## Run locally

```bash
cd worker
cp .dev.vars.example .dev.vars        # git-ignored; paste ANTHROPIC_API_KEY=... (or GEMINI_API_KEY)
npx wrangler dev                      # http://127.0.0.1:8787  (Vite proxies /api there)
curl http://127.0.0.1:8787/health     # providers: booleans only
```

## Deploy

```bash
cd worker
# 1. in wrangler.toml [vars] set  ENVIRONMENT = "production"  and  ALLOWED_ORIGINS = "https://your-site.example"
npx wrangler secret put ANTHROPIC_API_KEY      # and/or GEMINI_API_KEY
npx wrangler secret put WHISPERS_READ_TOKEN
npx wrangler deploy
```

Point the site at it: either route `your-site.example/api/*` to the Worker (it strips the `/api` prefix), or build the site with
`VITE_SPIRIT_URL=https://possessed-spirit.<account>.workers.dev` (a public URL, not a secret).

Tests: `npx vitest run worker` (provider traffic is mocked; nothing in the suite calls a real API).
Full API, env names and limits: `docs/_handoff/SPIRIT.md`.
