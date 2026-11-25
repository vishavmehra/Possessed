# Implementation Plan - Spirit Router

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/13 ticked. After: 2/13 ticked.

- [ ] 1. Baseline audit
  - Partial (2026-11-25): done: this reconciliation mapped every task to `worker/src/**`, `shared/cacheKey.ts`, `shared/offline/*`; `docs/_handoff/SPIRIT.md` records `npx tsc -p worker/tsconfig.json --noEmit` clean and `docs/_handoff/TOOLING.md` records `typecheck:worker` clean (2026-11-25); missing: a per-acceptance-criterion gap list was not written down, and `worker/tsconfig.test.json` has no recorded run.
  - Read `worker/src/**`, `shared/schemas.ts`, `shared/cacheKey.ts`, `shared/offline/*`; map acceptance criteria to code; list gaps; confirm `npx tsc -p worker/tsconfig.json` is the right typecheck for the worker (do not assume)
  - _Requirements: 1-6_

- [ ] 2. Cache key properties
  - Partial (2026-11-25): done: `shared/cacheKey.test.ts` (10/10) covers key-order independence, different input different key, and prompt version / model changing the key ("namespace, extra (prompt version / model) and input all change the key"), plus opaque keys; missing: no rule or test that rejects a secret-looking field from a key (`shared/cacheKey.ts` hashes whatever it is given), and language/brand are not asserted as separate cases.
  - Extend `shared/cacheKey.test.ts`: fast-check same input same key (key order independent), any changed field changes the key, prompt version/model/language/brand each change the key, no secret-looking field accepted into a key
  - _Requirements: 5.1_

- [ ] 3. Rate limiter
  - Partial (2026-11-25): done: `worker/src/units.test.ts` (13/13) "tokens stay within [0, capacity] and a denied request reports a positive wait", "a clock that goes backwards never mints tokens", "KvBuckets round-trips and ignores corrupt entries; IPs are hashed with the salt"; per-IP isolation through the handler in `worker/src/index.test.ts`; `worker/src/ratelimit.test.ts` (8/8) now exists for IPv6 buckets and the daily budget; missing: no test that a cost larger than capacity is denied.
  - Extend the token-bucket cases in `worker/src/units.test.ts` (there is no `ratelimit.test.ts`): `consume` never goes negative, refill is monotonic with the clock, cost > capacity is denied, `hashIp` is stable and salted, `MemoryBuckets` isolates clients
  - _Requirements: 5.3_

- [x] 4. Pipeline behaviour with fake providers
  - Evidence (reconciled 2026-11-25): code `worker/src/pipeline.ts`, `worker/src/tasks.ts`; test `worker/src/index.test.ts` ("invalid model JSON: one repair attempt, then offline fallback"), file passes 80/80 (same file: cache hit, timeout, provider 5xx/401, no key, `AI_DAILY_CALL_BUDGET`, leaked system prompt, guardrail rewrite cases). `worker/src/anthropic.test.ts` passes 15/15.
  - Extend `worker/src/index.test.ts` and `anthropic.test.ts` (there is no `pipeline.test.ts`; the pipeline is exercised through the handler): success path validates + caches; invalid JSON repaired once; timeout and provider error fall through to offline with `fallbackReason`; no keys -> offline for all five tasks; budget exhausted -> offline; injection output discarded; guardrail metadata present when text changed
  - Files: `worker/src/pipeline.ts`, `worker/src/tasks.ts`, `worker/src/providers/types.ts`
  - _Requirements: 3.2, 3.3, 3.4, 4.1, 4.3, 4.4_

- [ ] 5. HTTP surface
  - Partial (2026-11-25): done: `worker/src/index.test.ts` (80/80) covers 405 with `allow`, 404 with no stack trace, 413, 415, production CORS ("CORS: production allows only ALLOWED_ORIGINS (no localhost)"), `/health` offline with no keys, no key in any response; missing: the 400 test asserts `INVALID_INPUT` and no echo but not that the body carries `details`.
  - Extend `worker/src/index.test.ts` (exists), which calls the exported handler with `Request` objects: wrong method (405 + `allow`), unknown route (404), invalid body (400 with details), oversized identify (413), production CORS rejects non-allowed origins, `/health` reports offline with no keys, no response ever contains a key or stack trace
  - _Requirements: 1.1, 1.2, 1.4, 1.5, 6.1, 6.2_

- [ ] 6. Image validation
  - Partial (2026-11-25): done: magic bytes vs declared MIME and `data:` URLs ("identify: rejects bytes that do not match the declared type and data: URLs") and oversize body 413, in `worker/src/index.test.ts` (80/80); missing: no truncated-image case.
  - Test `checkImage` (magic-byte vs declared MIME, size cap, truncated data) for `/identify`
  - _Requirements: 2.1_

- [ ] 7. Coercion and schema conformance
  - Partial (2026-11-25): done: "rescaleDurations always sums to the target with every scene in 0.5..15 s" and `extractJson` in `worker/src/units.test.ts` (13/13); every offline output parses against its schema in `shared/offline/offline.test.ts` (60/60); missing: no direct tests that anchors are clamped to [0,1] or that fusion features are coerced to exactly three or rejected (`worker/src/coerce.ts` helpers `clamp`, `str`, `num`, `oneOf` have no direct tests).
  - Test `worker/src/coerce.ts`: anchors clamped to [0,1]; fusion features coerced to exactly three or rejected; `rescaleDurations` preserves the total within bounds; every offline output from `shared/offline/*` parses against its response schema
  - _Requirements: 4.1, 4.2_

- [ ] 8. Whispers route
  - Partial (2026-11-25): done: `worker/src/index.test.ts` (80/80) "stores an anonymised record (PII scrubbed, no network identifiers) and lists it newest first" and "read token: required when configured; production without a token is closed"; `worker/src/abuse.test.ts` (12/12) caps forged and flooded whispers; missing: `safeEqual` is tested only for correctness across lengths, not constant-time behaviour, and no test covers retention pruning by `WHISPER_RETENTION_DAYS`.
  - Test POST scrubs PII before storage and stores no identity; GET requires the bearer token in production and compares in constant time (`safeEqual`); retention pruning honours `WHISPER_RETENTION_DAYS`
  - Files: `worker/src/whispers.ts`
  - _Requirements: 6.2, 6.3_

- [ ] 9. Secret hygiene
  - Partial (2026-11-25): done: `docs/_handoff/TOOLING.md` "Results (real runs, 2026-11-25, shared machine)" records `secret-scan` over the whole repo clean (exit 0) and `--check-path worker/.dev.vars` blocked; `.gitignore` lists `.dev.vars`; `worker/.dev.vars.example` keys all have empty values (checked in this job without printing values); missing: no recorded run of the `.kiro/scripts/secret-guard.mjs` patterns over `src/`, `shared/`, `worker/`. The scanner was not run in this job.
  - Run `node scripts/secret-scan.mjs` (repository scanner) and the Kiro `.kiro/scripts/secret-guard.mjs` patterns over `src/`, `shared/`, `worker/`; confirm `.dev.vars` is gitignored and `.dev.vars.example` has empty values
  - _Requirements: 6.1_

- [x] 10. Client integration
  - Evidence (reconciled 2026-11-25): code `src/services/spirit.ts`; test `src/services/spirit.test.ts` ("live: POSTs JSON to /api/<route>, validates the response, exposes mode/latency, sends no credentials"), file passes 16/16. Stitch (`src/rituals/stitch/data.ts` via `runFusion`) and Unleash (`src/rituals/unleash/useUnleash.ts`) call this client; the other rituals are tracked in their own specs.
  - Review the typed client `src/services/spirit.ts` (exists, with `spirit.test.ts`), which calls `/api/<task>`, parses the envelope, validates `data` with the shared schema again, surfaces `meta.mode` so the UI can label offline results, and normalises errors; no keys, no direct provider calls
  - Replace per-ritual stubs (summon, possess, stitch, unleash, haunt) with this client in their own specs' tasks
  - _Requirements: 1.3, 3.5_

- [ ]* 11. Real-provider smoke test (needs credentials)
  - Partial (2026-11-25): done: `docs/_handoff/SPIRIT.md` records 5 live Anthropic calls through `wrangler dev` on 2026-11-25 (one per route, `mode:live`, model and latency per route, schema-valid); missing: Gemini was never called and its model ids are unverified; quality on real product photos was not evaluated. Not repeated in this job.
  - With keys in `worker/.dev.vars`, run `cd worker && npx wrangler dev`, call each route once, record provider, model, latency, and any schema failures honestly; confirm provider ids against the live model lists before enabling
  - _Requirements: 3_

- [ ]* 12. Deployment (needs owner action)
  - Not done (2026-11-25): no real `wrangler deploy` is recorded (`docs/_handoff/SPIRIT.md` records only `--dry-run`); `worker/wrangler.toml` has `ENVIRONMENT = "production"` and a D1 `SPIRIT_DB` block with a placeholder all-zero id, the KV binding is commented out, no R2 binding, and no secrets set.
  - Create KV/D1/R2 bindings, set secrets with `wrangler secret put`, set `ENVIRONMENT=production` and `ALLOWED_ORIGINS`; verify Cloudflare free-tier limits first (OPEN-010)

- [ ] 13. Run the checks
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run worker shared/cacheKey.test.ts shared/guardrails shared/offline` gave 21 files, 659 passed and 4 FAILED, all in `worker/src/prompts/liveAnswers.test.ts` (4/8: the two "stays within the ... length limit" cases and the two "when the brand bans every hedge" cases for /speak and /ask); the worker typecheck and lint were not run in this job.
  - `npx vitest run worker shared/cacheKey.test.ts shared/guardrails shared/offline`, then the worker typecheck, `npm run lint`; report exact results
