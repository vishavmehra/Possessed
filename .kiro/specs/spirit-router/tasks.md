# Implementation Plan - Spirit Router

All checkboxes are intentionally unchecked. The worker code exists from the overnight Claude Code build and is being edited concurrently by other agents; verify the tree before starting. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Real-provider checks need credentials the repo does not contain.

## Code status (Claude Code audit, 2026-11-25)

Status column = what a Claude Code audit of the tree found on 2026-11-25. It is NOT Kiro evidence and no box below is ticked: tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`.

| Task | Status in the tree |
|---|---|
| 1 | Audit redone by Claude Code; `worker/tsconfig.json` and `tsconfig.test.json` exist, the test config was never run |
| 2 | `shared/cacheKey.test.ts` exists; extend |
| 3 | Token bucket covered in `worker/src/units.test.ts`; no separate `ratelimit.test.ts` |
| 4 | Pipeline behaviour is tested through the HTTP handler with fake providers in `index.test.ts` and `anthropic.test.ts`; no `pipeline.test.ts` |
| 5 | `index.test.ts` exists (routing, guardrails, prompt safety, CORS, rate limit, secrets, whispers, arena wiring) |
| 6, 7 | Partly covered (`units.test.ts` model-output helpers and config); confirm `checkImage` and `rescaleDurations` cases |
| 8 | `/whispers` suite exists in `index.test.ts` |
| 9 | `scripts/secret-scan.mjs` (repo-wide scanner, has its own test) and `.kiro/scripts/secret-guard.mjs` exist; `worker/.dev.vars` is gitignored |
| 10 | Client done: `src/services/spirit.ts` + `spirit.test.ts`; per-ritual wiring is page work |
| 11, 12 | Not done; need credentials and an owner-run deploy |
| 13 | Not re-run by this audit |

- [ ] 1. Baseline audit
  - Read `worker/src/**`, `shared/schemas.ts`, `shared/cacheKey.ts`, `shared/offline/*`; map acceptance criteria to code; list gaps; confirm `npx tsc -p worker/tsconfig.json` is the right typecheck for the worker (do not assume)
  - _Requirements: 1-6_

- [ ] 2. Cache key properties
  - Extend `shared/cacheKey.test.ts`: fast-check same input same key (key order independent), any changed field changes the key, prompt version/model/language/brand each change the key, no secret-looking field accepted into a key
  - _Requirements: 5.1_

- [ ] 3. Rate limiter
  - Extend the token-bucket cases in `worker/src/units.test.ts` (there is no `ratelimit.test.ts`): `consume` never goes negative, refill is monotonic with the clock, cost > capacity is denied, `hashIp` is stable and salted, `MemoryBuckets` isolates clients
  - _Requirements: 5.3_

- [ ] 4. Pipeline behaviour with fake providers
  - Extend `worker/src/index.test.ts` and `anthropic.test.ts` (there is no `pipeline.test.ts`; the pipeline is exercised through the handler): success path validates + caches; invalid JSON repaired once; timeout and provider error fall through to offline with `fallbackReason`; no keys -> offline for all five tasks; budget exhausted -> offline; injection output discarded; guardrail metadata present when text changed
  - Files: `worker/src/pipeline.ts`, `worker/src/tasks.ts`, `worker/src/providers/types.ts`
  - _Requirements: 3.2, 3.3, 3.4, 4.1, 4.3, 4.4_

- [ ] 5. HTTP surface
  - Extend `worker/src/index.test.ts` (exists), which calls the exported handler with `Request` objects: wrong method (405 + `allow`), unknown route (404), invalid body (400 with details), oversized identify (413), production CORS rejects non-allowed origins, `/health` reports offline with no keys, no response ever contains a key or stack trace
  - _Requirements: 1.1, 1.2, 1.4, 1.5, 6.1, 6.2_

- [ ] 6. Image validation
  - Test `checkImage` (magic-byte vs declared MIME, size cap, truncated data) for `/identify`
  - _Requirements: 2.1_

- [ ] 7. Coercion and schema conformance
  - Test `worker/src/coerce.ts`: anchors clamped to [0,1]; fusion features coerced to exactly three or rejected; `rescaleDurations` preserves the total within bounds; every offline output from `shared/offline/*` parses against its response schema
  - _Requirements: 4.1, 4.2_

- [ ] 8. Whispers route
  - Test POST scrubs PII before storage and stores no identity; GET requires the bearer token in production and compares in constant time (`safeEqual`); retention pruning honours `WHISPER_RETENTION_DAYS`
  - Files: `worker/src/whispers.ts`
  - _Requirements: 6.2, 6.3_

- [ ] 9. Secret hygiene
  - Run `node scripts/secret-scan.mjs` (repository scanner) and the Kiro `.kiro/scripts/secret-guard.mjs` patterns over `src/`, `shared/`, `worker/`; confirm `.dev.vars` is gitignored and `.dev.vars.example` has empty values
  - _Requirements: 6.1_

- [ ] 10. Client integration
  - Review the typed client `src/services/spirit.ts` (exists, with `spirit.test.ts`), which calls `/api/<task>`, parses the envelope, validates `data` with the shared schema again, surfaces `meta.mode` so the UI can label offline results, and normalises errors; no keys, no direct provider calls
  - Replace per-ritual stubs (summon, possess, stitch, unleash, haunt) with this client in their own specs' tasks
  - _Requirements: 1.3, 3.5_

- [ ]* 11. Real-provider smoke test (needs credentials)
  - With keys in `worker/.dev.vars`, run `cd worker && npx wrangler dev`, call each route once, record provider, model, latency, and any schema failures honestly; confirm provider ids against the live model lists before enabling
  - _Requirements: 3_

- [ ]* 12. Deployment (needs owner action)
  - Create KV/D1/R2 bindings, set secrets with `wrangler secret put`, set `ENVIRONMENT=production` and `ALLOWED_ORIGINS`; verify Cloudflare free-tier limits first (OPEN-010)

- [ ] 13. Run the checks
  - `npx vitest run worker shared/cacheKey.test.ts shared/guardrails shared/offline`, then the worker typecheck, `npm run lint`; report exact results
