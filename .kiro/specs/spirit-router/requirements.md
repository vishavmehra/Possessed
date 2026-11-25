# Requirements Document - Spirit Router

## Introduction

The Spirit Router is the only cloud AI boundary. A Cloudflare Worker validates requests, selects a provider/model, builds versioned prompts, validates and guardrails model output, caches, rate-limits, tracks usage and degrades to a labelled offline mode. Authority: `CLAUDE.md` section 10, `docs/05_TECHNICAL_ARCHITECTURE.md` section 6, `docs/07_AI_AND_VOICE_ARCHITECTURE.md` sections 4-6, `docs/16_SECURITY_PRIVACY_AND_DATA.md` sections 11-13 and 21-22.

**Implementation baseline (honest status, 2026-11-18):** `worker/src/` exists from the overnight Claude Code build: `index.ts` (routing, CORS, request id), `tasks.ts` (identify, speak, ask, fuse, script task definitions + `PROMPT_VERSIONS`), `pipeline.ts` (`runTask`), `providers/{gemini,anthropic,types}.ts`, `prompts/*`, `cache.ts` (memory LRU + KV), `ratelimit.ts` (token buckets), `whispers.ts`, `config.ts`, `env.ts`, `errors.ts`, `arena/cf.ts` (Durable Object adapter types), `wrangler.toml`, `.dev.vars.example`. No worker test file existed when this spec was written. The worker has NOT been run against a real provider by Kiro; provider credentials, quotas and model ids are unverified (the credit request is not proof of approval). Model ids in `.dev.vars.example` are defaults to verify against live provider lists.

Provider set conflict (unresolved): `docs/14` and `docs/07` mention Nebius; `CLAUDE.md` 10.3 names Gemini and Claude. The code implements Gemini and Anthropic only.

## Requirements

### Requirement 1: Endpoints and envelope

**User Story:** As the frontend, I want one validated API for all AI work, so that no component handles provider keys.

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL expose `POST /identify`, `/speak`, `/fuse`, `/script`, `/ask`, `GET /health`, and `POST|GET /whispers` (the Vite dev server proxies `/api` to `:8787`; the `/api` prefix is stripped).
2. WHEN a request arrives THE SYSTEM SHALL validate method, content type, size (identify has a larger body limit), and the body against the matching request schema in `shared/schemas.ts`; IF invalid THEN THE SYSTEM SHALL return `INVALID_INPUT` with field-level details and without echoing secrets.
3. THE SYSTEM SHALL respond with `{ ok: true, data, meta }` on success where `meta` includes `requestId`, `latencyMs`, `mode` (`live` or `offline`), provider, model, `cached`, attempts, `promptVersion`, and any `fallbackReason`.
4. THE SYSTEM SHALL return errors as stable codes (`INVALID_INPUT, PAYLOAD_TOO_LARGE, UNSUPPORTED_MEDIA_TYPE, METHOD_NOT_ALLOWED, NOT_FOUND, UNAUTHENTICATED, FORBIDDEN, RATE_LIMITED, PROVIDER_UNAVAILABLE, MODEL_TIMEOUT, INVALID_MODEL_OUTPUT, BUDGET_EXCEEDED, INTERNAL_ERROR`) with a request id and no stack traces, raw prompts, env vars or provider payloads.
5. THE SYSTEM SHALL set `x-spirit-mode` and, on fallback, `x-spirit-fallback` response headers.

**Verification:** worker tests (to create under `worker/src/*.test.ts`; vitest includes `worker/**/*.test.ts`).

### Requirement 2: Image and input safety

**Priority:** P0

#### Acceptance Criteria

1. WHEN `/identify` receives an image THE SYSTEM SHALL verify actual content type and size (not the declared extension), reject oversized or malformed images (`checkImage`), and never log the image.
2. THE SYSTEM SHALL treat all user text, product descriptions and QR content as untrusted: fence it in prompts and sanitise with `sanitizeUserInput`.
3. THE SYSTEM SHALL reject unknown routes and wrong methods with `NOT_FOUND` / `METHOD_NOT_ALLOWED` and an `allow` header.

### Requirement 3: Provider routing and fallback

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL select providers per task from configuration (`SPIRIT_ROUTE_<TASK>` overrides, tiers `flash|lite|sonnet|haiku`) with ids from environment variables, never hard-coded in handlers.
2. IF a provider is not configured, errors, times out (`AI_REQUEST_TIMEOUT_MS`), or the budget is exhausted (`AI_DAILY_CALL_BUDGET`) THEN THE SYSTEM SHALL try the next route and finally answer from the labelled offline spirit built from `shared/offline/*`, with `meta.mode = 'offline'`.
3. IF no provider key is configured THEN THE SYSTEM SHALL still answer every route in offline mode and `/health` SHALL report `mode: 'offline'`.
4. WHEN a model returns malformed or schema-invalid JSON THE SYSTEM SHALL make one bounded repair attempt, then fall back; it SHALL NOT retry indefinitely.
5. THE SYSTEM SHALL NOT claim a provider is active because an adapter exists; `/health.providers` SHALL reflect configured keys only.

### Requirement 4: Output validation and guardrails

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL validate every model response against the response schema (`ProductIdentity`, `SpeakResponse`, `AskResponse`, `FuseResponse`, `ReelScript`) and SHALL NOT return unvalidated provider output.
2. THE SYSTEM SHALL clamp face anchors and coerce recoverable near-misses (`worker/src/coerce.ts`) without inventing facts.
3. THE SYSTEM SHALL run `checkText` on all generated dialogue, answers, concept text and reel text, apply brand banned words and restrictions, and report `meta.guardrail` when text was changed or blocked.
4. THE SYSTEM SHALL detect output prompt-injection (`detectOutputInjection`) and discard such output.
5. THE SYSTEM SHALL never mark a guessed brand or attribute as verified in identity output.

### Requirement 5: Caching, rate limits and cost

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL cache validated results under a deterministic key (`shared/cacheKey.ts`) that includes every input affecting the result (task, canonicalised request, prompt version, model, language, brand) and excludes transient state and secrets; WHERE `AI_CACHE_ENABLED` is false THE SYSTEM SHALL skip the cache.
2. THE SYSTEM SHALL NOT serve one user's private response under another's key.
3. THE SYSTEM SHALL rate-limit per hashed client IP (salted; raw IP never stored) with stricter limits for public routes, returning `RATE_LIMITED` with retry guidance.
4. THE SYSTEM SHALL use KV when `SPIRIT_KV` is bound and in-memory stores otherwise, and `/health.storage` SHALL report which.
5. THE SYSTEM SHALL log structured request events (route, task, mode, provider, model, cached, attempts, tokens, error code) without request bodies, answers, images or PII.

### Requirement 6: Secrets and CORS

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL read provider keys only from Worker secrets or `worker/.dev.vars` (gitignored); no key SHALL appear in the repository, client bundle, responses, or logs.
2. WHERE `ENVIRONMENT=production` THE SYSTEM SHALL restrict CORS to `ALLOWED_ORIGINS`, drop localhost, and require `WHISPERS_READ_TOKEN` (constant-time comparison) for `GET /whispers`.
3. THE SYSTEM SHALL store Whispers without identity fields, scrubbed with `scrubForStorage`, with a retention window (`WHISPER_RETENTION_DAYS`).

## Open questions

- OPEN-005 provider/model configuration; OPEN-010 deployment configuration; neither is verified.
- Numeric rate-limit values, body limits and retention are defaults in code, not documented requirements; record them in `docs/14` once decided.
- Should `/ask` look product facts up server-side instead of trusting client-supplied identity (docs/16 flags this)?
- Nebius: in scope or not?
