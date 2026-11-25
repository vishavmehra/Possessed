# Implementation Plan - Nebius Provider

Tick a box only when the work was done and verified. Wiring tasks belong to the engineer who owns `worker/src/index.ts`, `config.ts` and routing. Reconciled 2026-11-25 in a Kiro IDE session: every box was re-checked against the tree and the cited test files were run with `node node_modules/vitest/vitest.mjs run <file>`; typecheck and lint were not run in this job. Before: 4/7 ticked. After: 4/7 ticked.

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
  - Not done (2026-11-25): nothing in `worker/src` outside `providers/nebius.ts` and its test references Nebius (no `'nebius'` in the `Provider.id` union in `worker/src/providers/types.ts`, no `NEBIUS_API_KEY` in env/config, no provider construction, no harness test).

- [ ]* 6. Live verification (needs a Nebius key)
  - `GET /v1/models`, choose and confirm model ids (vision for `identify`), one real call per route, record in `docs/kirojournal.md`
  - _Requirements: 7_
  - Not done (2026-11-25): no recorded live Nebius call or model list in `docs/kirojournal.md` or `docs/_handoff/*.md`; the adapter is not wired, so no route can call it.

- [ ]* 7. Docs
  - README privacy note, `docs/16`, `docs/14` provider decision
  - _Requirements: 7.5_
  - Not done (2026-11-25): `README.md` only says the adapter exists and is not wired (Providers note), not that Nebius may receive the product crop; `docs/16` line 151 and `docs/14` still carry only the original "may use Gemini, Nebius and Claude" / "To verify" text, with no provider decision.
