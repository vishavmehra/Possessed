# Implementation Plan - Nebius Provider

Tick a box only when the work was done and verified. Wiring tasks belong to the engineer who owns `worker/src/index.ts`, `config.ts` and routing.

- [x] 1. Spec
  - `requirements.md`, `design.md` (including the Integration section), `tasks.md`
  - _Requirements: all_

- [x] 2. Adapter
  - `worker/src/providers/nebius.ts`: `createNebius(apiKey, fetchImpl)`, text and `image_url` data URL input, JSON mode, `<think>`/fence cleanup, typed errors, abort handling, key never logged or returned
  - _Requirements: 1, 2, 3, 4, 5, 6_

- [x] 3. Mocked-fetch tests
  - `worker/src/providers/nebius.test.ts`: success, image request shape, HTTP errors, invalid JSON, cleanup, rejected, timeout and network, secret leakage
  - _Requirements: 1-6_

- [x] 4. Run the tests
  - `npx vitest run worker/src/providers/nebius.test.ts` (result recorded in the task summary)

- [ ] 5. Integration (owner of index.ts/config.ts)
  - Apply `design.md` "Integration" steps 1-6, add the harness test from step 8
  - _Requirements: 7_

- [ ]* 6. Live verification (needs a Nebius key)
  - `GET /v1/models`, choose and confirm model ids (vision for `identify`), one real call per route, record in `docs/kirojournal.md`
  - _Requirements: 7_

- [ ]* 7. Docs
  - README privacy note, `docs/16`, `docs/14` provider decision
  - _Requirements: 7.5_
