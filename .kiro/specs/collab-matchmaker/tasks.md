# Implementation Plan - Collab Matchmaker (F22)

Boxes are ticked only for work that exists in the repository and was verified by running `npx vitest run shared/matchmaker` (26 tests passed, 1 file, 2026-11-25). Unticked items were not done. This work was done in a Kiro CLI session; it is not yet recorded in `docs/kirojournal.md` (append-only, owner to add). Reconciled 2026-11-25 in a Kiro IDE session: every box was re-checked against the tree and the cited test files were run with `node node_modules/vitest/vitest.mjs run <file>`; typecheck and lint were not run in this job. Before: 21/25 ticked. After: 20/25 ticked.

- [x] 1. Spec
  - Evidence (reconciled 2026-11-25): documents `.kiro/specs/collab-matchmaker/requirements.md`, `.kiro/specs/collab-matchmaker/design.md`, `.kiro/specs/collab-matchmaker/tasks.md`.
  - [x] 1.1 `requirements.md` with EARS acceptance criteria
  - [x] 1.2 `design.md` with API, pipeline, signals and properties
  - [x] 1.3 `tasks.md`

- [x] 2. Scoring helpers in `shared/matchmaker/index.ts`
  - Evidence (reconciled 2026-11-25): code `shared/matchmaker/index.ts` (`useCaseDomains`, `scoreUseCase`, `scoreBuyer`, `sharedBuyerWords`, `hexToHsl`, `colorHarmony`, `scoreColor`, `scoreMaterial`, `scorePersonality`, `scoreSignals`, `scorePair`, `SAME_CATEGORY_FACTOR = 0.6`); test `shared/matchmaker/matchmaker.test.ts` ("rates food + drink use cases above same-domain use cases", "scores shared buyer words above disjoint ones and handles missing buyers", "parses hex safely and scores colour harmony", "scores material contrast", "uses the chemistry table, symmetric, before slider contrast", "lowers the total when categories match"), file passes 26/26.
  - [x] 2.1 `useCaseDomains`, `scoreUseCase` (domain complement table)
  - [x] 2.2 `scoreBuyer`, `sharedBuyerWords`
  - [x] 2.3 `hexToHsl`, `colorHarmony`, `scoreColor`
  - [x] 2.4 `scoreMaterial`
  - [x] 2.5 `scorePersonality` (chemistry table, then slider contrast)
  - [x] 2.6 `scoreSignals`, `scorePair` (same-category factor 0.6)
  - _Requirements: 2.1, 2.2, 2.3, 2.4_

- [x] 3. `suggestPairings(creatures, products, options)`
  - Evidence (reconciled 2026-11-25): code `shared/matchmaker/index.ts` (`suggestPairings`: id dedupe, product lookup, `includeFusions`, `excludePairs`, greedy pick with `MAX_PAIRINGS_PER_CREATURE = 2` and a relaxed second pass; `buildReason` capped at `MAX_REASON_LENGTH = 280`); test `shared/matchmaker/matchmaker.test.ts` ("limits any creature to 2 of the 3 pairings and sorts by score", "drops creatures whose product is missing and de-duplicates creature ids", "honours excludePairs in either order", "gives every pairing a non-empty, specific, bounded reason and finite scores"), file passes 26/26.
  - [x] 3.1 Candidate selection (dedupe ids, product must resolve, fusion filter, `excludePairs`)
  - [x] 3.2 Greedy top-3 with per-creature cap 2, relaxed only when needed
  - [x] 3.3 `buildReason` from the two strongest signals, max 280 characters
  - _Requirements: 1.1-1.5, 3.1-3.4, 4.1-4.6_

- [x] 4. Tests in `shared/matchmaker/matchmaker.test.ts`
  - Evidence (reconciled 2026-11-25): test `shared/matchmaker/matchmaker.test.ts` ("returns exactly 3 distinct pairings of distinct demo creatures", "works on deep-frozen copies", "skips fusion creatures unless includeFusions is set", "returns all possible pairs and flags insufficient below 3 candidates", "does not throw on missing optional data", "is deterministic and independent of input order", "respects excludePairs"), file passes 26/26.
  - [x] 4.1 Example tests on the 12 demo creatures (count, distinct pairs, cap, reasons, cross-category, order independence, frozen inputs, `excludePairs`, fusions)
  - [x] 4.2 Small-input cases (3 candidates, fewer than 3, orphan creatures, duplicate ids)
  - [x] 4.3 Unit tests for each scoring helper
  - [x] 4.4 fast-check properties: exactly 3 distinct pairs, no self-pair, determinism and order independence, no mutation, specific non-empty reasons, `excludePairs`
  - _Requirements: all_

- [ ] 5. Not done (out of scope for this task)
  - [x] 5.1 `npm run typecheck` and `npm run lint` on the new files (only the vitest command was run)
    - Verified 2026-12-02: `npx tsc -p tsconfig.json --noEmit` (includes `shared/`) reported no errors; `npx eslint shared/matchmaker` reported no problems.
  - [x] 5.2 Stitch UI: a "Suggested pairs" strip that loads the pair onto the operating table, labelled "suggested by Possessed rules", not AI
    - Done 2026-12-02: `src/rituals/stitch/matches.ts` (`suggestFor`) and the strip in `StitchPage.tsx`. Verified 2026-12-02 in the running app with `scratch/flows/verify15-edge.mjs` (3 suggestions, "Scored from product data and personality chemistry by fixed rules", one tap loads both slots and the URL carries `a` and `b`). With one specimen already on the table, every suggestion now includes it (`mustInclude`, tested in `matches.test.ts`).
  - [ ] 5.3 Append a factual entry to `docs/kirojournal.md`
    - Not done (2026-11-25): `docs/kirojournal.md` only names `collab-matchmaker` in a list of related specs (line 61); there is no entry for this work.
  - [ ] 5.4 Update `docs/14_DECISIONS_AND_CHANGELOG.md` and the README layout line for `shared/matchmaker/`
    - Partial (2026-11-25): done: the README layout block lists `matchmaker` under `shared/` (`README.md`, "matchmaker (no DOM; imported by the app and the Worker)"); missing: any `docs/14_DECISIONS_AND_CHANGELOG.md` entry (it only has the original stretch-list line "- Collab Matchmaker.").
