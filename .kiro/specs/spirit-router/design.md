# Design Document - Spirit Router

## Overview

A single Cloudflare Worker (`worker/src/index.ts`) with no framework. Each AI route is a `TaskDef` (request schema, response schema, prompt builder, offline fallback, guardrail hook) run by one generic pipeline (`runTask`). Providers are adapters behind `Provider`. All shared logic (schemas, guardrails, cache keys, offline spirit) lives in `shared/` so the browser and the Worker agree.

## Architecture

```mermaid
sequenceDiagram
  participant B as Browser
  participant I as index.ts
  participant L as ratelimit.ts
  participant P as pipeline.runTask
  participant K as cache.ts (KV or memory)
  participant A as providers/gemini | anthropic
  participant G as shared/guardrails
  participant O as shared/offline
  B->>I: POST /api/<task> (JSON)
  I->>I: CORS, method, size, schema validate
  I->>L: consume(token bucket)
  I->>P: runTask(def, req, rc)
  P->>K: get(cacheKey)
  alt cache hit
    K-->>P: validated result
  else miss
    P->>A: generate(prompt) with timeout
    A-->>P: text or error
    P->>P: parse + schema validate (1 repair)
    P->>G: checkText / injection check
    P-->>O: on failure: offline result (labelled)
    P->>K: set(result)
  end
  P-->>I: { data, meta }
  I-->>B: { ok, data, meta } + x-spirit-mode
```

## Components

| Concern | Path |
|---|---|
| Entry, routing, CORS, errors | `worker/src/index.ts`, `http.ts`, `errors.ts` |
| Config, env, budgets | `worker/src/config.ts`, `env.ts`, `wrangler.toml`, `.dev.vars.example` |
| Tasks and prompt versions | `worker/src/tasks.ts`, `prompts/{common,identify,speak,fuse,script}.ts` |
| Pipeline | `worker/src/pipeline.ts` |
| Providers | `worker/src/providers/{types,gemini,anthropic}.ts`; `nebius.ts` (adapter only, not wired; see the `nebius-provider` spec) |
| Browser client | `src/services/spirit.ts` (`spirit.identify/speak/fuse/script/ask`, `logWhisper`, `listWhispers`, `health`; labels `mode`, never throws except invalid input or abort) |
| Cache | `worker/src/cache.ts` (`MemoryLru`, `KvCache`), `shared/cacheKey.ts` |
| Rate limit | `worker/src/ratelimit.ts` (`consume`, `RateLimiter`, `hashIp`) |
| Coercion | `worker/src/coerce.ts` |
| Whispers | `worker/src/whispers.ts`, `shared/whispers/*` |
| Arena (Durable Object) | `worker/src/arena/{ArenaRoom,router,index,cf}.ts` (see `haunted-arena` spec) |
| Logging | `worker/src/log.ts` |
| Contracts | `shared/schemas.ts` (request/response, `SpiritErrorCode`, `SpiritMeta`, `SPIRIT_TASKS`) |

## Contracts

Response envelope `{ ok: true, data, meta } | { ok: false, error: { code, message, requestId, details? } }`. Stable `SpiritErrorCode`s map to HTTP status and retryability in `ERROR_META`. Prompt versions are per task in `PROMPT_VERSIONS`; any persona/output-structure change bumps the version, which changes cache keys.

## Failure matrix

| Condition | Result |
|---|---|
| bad schema | 400 `INVALID_INPUT` with field details |
| oversize / wrong media | 413 / 415 |
| rate exceeded | 429 `RATE_LIMITED` |
| provider down / timeout / invalid JSON after repair / budget out | next route, finally offline mode (200, `meta.mode='offline'`, `fallbackReason`) |
| unexpected exception | 500 `INTERNAL_ERROR`, generic message |

## Security notes

Keys only in Worker secrets (`wrangler secret put`) or gitignored `worker/.dev.vars`. Body, image and answer content never logged. IPs hashed with a salt. Production closes CORS to `ALLOWED_ORIGINS` and protects `GET /whispers` with a bearer token compared in constant time.

## Testing strategy

- Pure units: `consume` token-bucket math (never negative, refills monotonically), `canonicalJson`/`cacheKey` determinism and sensitivity (fast-check), `coerce`, `rescaleDurations` (sum preserved, bounds), error mapping.
- Pipeline with fake providers and an injected clock/sleep: valid output cached; invalid JSON repaired once then fallback; timeout -> next route; no keys -> offline for every task; guardrail changes reported; cache key differs on prompt version bump.
- HTTP: `fetch(request)` handler called directly with `Request` objects (no network): method/size/schema errors, CORS in production mode, `/health` shape, secrets absent from every response.
- Real providers: separate, clearly marked, only when credentials exist; record results honestly in `docs/kirojournal.md`.
