# Implementation Plan - Collab Matchmaker (F22)

Boxes are ticked only for work that exists in the repository and was verified by running `npx vitest run shared/matchmaker` (26 tests passed, 1 file, 2026-11-25). Unticked items were not done. This work was done in a Kiro CLI session; it is not yet recorded in `docs/kirojournal.md` (append-only, owner to add).

- [x] 1. Spec
  - [x] 1.1 `requirements.md` with EARS acceptance criteria
  - [x] 1.2 `design.md` with API, pipeline, signals and properties
  - [x] 1.3 `tasks.md`

- [x] 2. Scoring helpers in `shared/matchmaker/index.ts`
  - [x] 2.1 `useCaseDomains`, `scoreUseCase` (domain complement table)
  - [x] 2.2 `scoreBuyer`, `sharedBuyerWords`
  - [x] 2.3 `hexToHsl`, `colorHarmony`, `scoreColor`
  - [x] 2.4 `scoreMaterial`
  - [x] 2.5 `scorePersonality` (chemistry table, then slider contrast)
  - [x] 2.6 `scoreSignals`, `scorePair` (same-category factor 0.6)
  - _Requirements: 2.1, 2.2, 2.3, 2.4_

- [x] 3. `suggestPairings(creatures, products, options)`
  - [x] 3.1 Candidate selection (dedupe ids, product must resolve, fusion filter, `excludePairs`)
  - [x] 3.2 Greedy top-3 with per-creature cap 2, relaxed only when needed
  - [x] 3.3 `buildReason` from the two strongest signals, max 280 characters
  - _Requirements: 1.1-1.5, 3.1-3.4, 4.1-4.6_

- [x] 4. Tests in `shared/matchmaker/matchmaker.test.ts`
  - [x] 4.1 Example tests on the 12 demo creatures (count, distinct pairs, cap, reasons, cross-category, order independence, frozen inputs, `excludePairs`, fusions)
  - [x] 4.2 Small-input cases (3 candidates, fewer than 3, orphan creatures, duplicate ids)
  - [x] 4.3 Unit tests for each scoring helper
  - [x] 4.4 fast-check properties: exactly 3 distinct pairs, no self-pair, determinism and order independence, no mutation, specific non-empty reasons, `excludePairs`
  - _Requirements: all_

- [ ] 5. Not done (out of scope for this task)
  - [ ] 5.1 `npm run typecheck` and `npm run lint` on the new files (only the vitest command was run)
  - [ ] 5.2 Stitch UI: a "Suggested pairs" strip that loads the pair onto the operating table, labelled "suggested by Possessed rules", not AI
  - [ ] 5.3 Append a factual entry to `docs/kirojournal.md`
  - [ ] 5.4 Update `docs/14_DECISIONS_AND_CHANGELOG.md` and the README layout line for `shared/matchmaker/`
