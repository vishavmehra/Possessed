# Implementation Plan - Nebius Provider

Tick a box only when the work was done and verified. Wiring tasks belong to the engineer who owns `worker/src/index.ts`, `config.ts` and routing. Reconciled 2026-11-25 in a Kiro IDE session: every box was re-checked against the tree and the cited test files were run with `node node_modules/vitest/vitest.mjs run <file>`; typecheck and lint were not run in this job. Before: 4/7 ticked. After: 4/7 ticked. Updated 2026-12-02: task 5 was implemented and tested with mocked providers; it stays unticked until the one remaining item is done (see below). Nothing has been run against the live Nebius API.

- [x] 1. Spec
  - `requirements.md`, `design.md` (including the Integration section), `tasks.md`
  - _Requirements: all_
  - Evidence (reconciled 2026-11-25): documents `.kiro/specs/nebius-provider/requirements.md`, `.kiro/specs/nebius-provider/design.md` (has an "## Integration" section, steps 1-9), `.kiro/specs/nebius-provider/tasks.md`.

- [x] 2. Adapter
  - `worker/src/providers/nebius.ts`: `createNebius(apiKey, fetchImpl)`, text and `image_url` data URL input, JSON mode, `<think>`/fence cleanup, typed errors, abort handling, key never logged or returned
  - _Requirements: 1, 2, 3, 4, 5, 6_
  - Evidence (reconciled 2026-11-25): code `worker/src/providers/nebius.ts` (`createNebius`, `cleanJsonText`, `response_format: { type: 'json_object' }`, `ProviderError` mapping, key-echo label filter); test `worker/src/providers/nebius.test.ts` ("sends an image as an image_url data URL next to the text"), file passes 8/8.

- [x] 3. Mocked-fetch tests
  - `worker/src/providers/nebius.test.ts`: success, image request shape, HTTP errors, invalid JSON, cleanup, rejected, timeout and network, secret leakage
  - _Requirements: 1-6_
  - Evidence (reconciled 2026-11-25): test `worker/src/providers/nebius.test.ts` ("maps HTTP errors to typed ProviderErrors with a status and a safe label", "maps an abort (timeout) to "timeout" and a thrown fetch to "network"", "never leaks the key in errors, messages, labels or returned text"), file passes 8/8.

- [x] 4. Run the tests
  - `npx vitest run worker/src/providers/nebius.test.ts` (result recorded in the task summary)
  - Evidence (reconciled 2026-11-25): re-run as `node node_modules/vitest/vitest.mjs run worker/src/providers/nebius.test.ts`: 1 file, 8/8 passed ("succeeds: request shape, auth header, parsed text and usage").

- [ ] 5. Integration (owner of index.ts/config.ts)
  - Apply `design.md` "Integration" steps 1-6, add the harness test from step 8
  - _Requirements: 7_
  - [x] Step 1: `Provider.id` widened to include `'nebius'` (`worker/src/providers/types.ts`); `createNebius` now returns `Provider`.
  - [x] Step 2: `NEBIUS_API_KEY`, `NEBIUS_MODEL_FLASH`, `NEBIUS_MODEL_LITE` and `NEBIUS_FLASH_VISION` in `worker/src/env.ts`.
  - [x] Step 3: `worker/src/config.ts`: `ProviderId`, tiers, `parseRoute` (`nebius:flash|lite`), `Config.keys/configured/models/nebiusVision`, key accepted only through `looksLikeKey`, Nebius appended as the LAST step of every default route (identify and fuse/script on flash, speak and ask on lite). `resolveRoute` skips a Nebius step for `identify` unless it is the flash tier and the flash model is configured as vision-capable (default model: yes; an overridden `NEBIUS_MODEL_FLASH` counts as text only unless `NEBIUS_FLASH_VISION=true`).
  - [x] Step 4: provider construction in `worker/src/index.ts` (wrapped by the same daily-call-budget meter as the other providers); `RunContext.providers` typed by `ProviderId` in `worker/src/pipeline.ts`.
  - [x] Step 5: `shared/schemas.ts` `HealthResponse.providers` gains `nebius: z.boolean().optional()` (optional, so a Worker deployed before the fallback still parses). `SpiritMeta.provider` is a free string, so `meta.provider = "nebius"` validates.
  - [x] Step 6: `worker/.dev.vars.example` documents `NEBIUS_API_KEY=` (empty) and the model, vision and route overrides.
  - [x] Step 8: `worker/src/nebius-fallback.test.ts` (39 tests, mocked provider traffic only): route order and Nebius-only resolution, no key / placeholder key skips Nebius, identify vision rule, `parseRoute`, a 429 or 503 from Anthropic falls through to Nebius on all five routes (request shape, Bearer header, image data URL for identify, `meta.provider = "nebius"`), both providers down ends in the labelled offline spirit, healthy Anthropic never triggers a Nebius call, one repair attempt then offline on invalid output, `<think>`/fence cleanup, model overrides, daily call budget applies to Nebius, an Anthropic attempt timeout still leaves time for Nebius, cache hit, `/health.providers.nebius` true/false, and a fast-check property that a key echoed in provider errors never reaches a response, header or log line.
  - Evidence (2026-12-02): `node node_modules/vitest/vitest.mjs run worker`: 17 files, 312/312 passed (includes `worker/src/providers/nebius.test.ts` 8/8 and `worker/src/nebius-fallback.test.ts` 39/39). `npx eslint` on the touched files: clean. `npx tsc -p worker/tsconfig.json --noEmit` and `-p worker/tsconfig.test.json --noEmit`: no error in any file this work touched (the remaining errors are in other files: `shared/offline/script.ts`, `src/data/*`, `worker/src/publish/*`, `worker/src/abuse.test.ts`, `worker/src/reels/reels.test.ts`).
  - Model ids (2026-12-02): `GET /v1/models` listed neither design default (`Qwen/Qwen2.5-VL-72B-Instruct`, `meta-llama/Llama-3.3-70B-Instruct`). The defaults are now `google/gemma-3-27b-it` (flash and vision) and `Qwen/Qwen3-30B-A3B-Instruct-2507` (lite). A direct `/v1/chat/completions` call with `response_format: json_object` returned valid JSON from both, and gemma answered an image prompt. No route has yet fallen through to Nebius in production, so task 6 stays open.

- [ ]* 6. Live verification (needs a Nebius key)
  - `GET /v1/models`, choose and confirm model ids (vision for `identify`), one real call per route, record in `docs/kirojournal.md`
  - _Requirements: 7_
  - Not done (2026-11-25): no recorded live Nebius call or model list in `docs/kirojournal.md` or `docs/_handoff/*.md`; the adapter is not wired, so no route can call it.

- [ ]* 7. Docs
  - README privacy note, `docs/16`, `docs/14` provider decision
  - _Requirements: 7.5_
  - Not done (2026-11-25): `README.md` only says the adapter exists and is not wired (Providers note), not that Nebius may receive the product crop; `docs/16` line 151 and `docs/14` still carry only the original "may use Gemini, Nebius and Claude" / "To verify" text, with no provider decision.
