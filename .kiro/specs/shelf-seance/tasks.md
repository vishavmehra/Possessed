# Implementation Plan - Shelf Seance (F50)

Boxes are ticked only for work that exists in the repository and was verified by running `node node_modules/vitest/vitest.mjs run src/engine/shelf` (6 files, 37 tests passed, 2026-11-25) and `npx.cmd eslint src/engine/shelf` (no findings). `tsc` was not run (left to the reviewer). Unticked items were not done. This work was done in a Kiro IDE session; it is not yet recorded in `docs/kirojournal.md` (append-only, owner to add). Reconciled 2026-11-25 in a Kiro IDE session: every box was re-checked against the tree and the cited test files were run with `node node_modules/vitest/vitest.mjs run <file>`; typecheck and lint were not run in this job. Before: 33/40 ticked. After: 33/40 ticked.

- [x] 1. Spec
  - Evidence (reconciled 2026-11-25): documents `.kiro/specs/shelf-seance/requirements.md`, `.kiro/specs/shelf-seance/design.md`, `.kiro/specs/shelf-seance/tasks.md`.
  - [x] 1.1 `requirements.md` with EARS acceptance criteria
  - [x] 1.2 `design.md` with pipeline, interfaces, scoring, NMS, failure handling and properties
  - [x] 1.3 `tasks.md`

- [x] 2. Types in `src/engine/shelf/types.ts` (`ShelfSeed`, `ShelfCandidate`, `ShelfProduct` ready/failed, reasons, `SHELF_MAX_PRODUCTS`)
  - _Requirements: 4.2, 4.3, 6.1_
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/types.ts` (`ShelfSeed`, `ShelfCandidate`, `ShelfProductReady`, `ShelfProductFailed`, `SeedRejectReason`, `ProductFailureCode`, `SHELF_MAX_PRODUCTS = 4`); test `src/engine/shelf/assemble.test.ts` ("turns each kind of unusable output into a labelled failure"), file passes 3/3.

- [x] 3. Seeds in `seeds.ts`
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/seeds.ts` (`tapSeeds`, `gridSeeds` default 8 x 3, `GRID_LIMITS`, `seedToPixel`); test `src/engine/shelf/seeds.test.ts` ("drops taps outside the photo and double taps, keeps original indices", "caps at four even when asked for more", "defaults to an 8 x 3 row-major grid inside the margin", "clamps invalid options instead of throwing", "property: always a valid pixel"), file passes 7/7.
  - [x] 3.1 `tapSeeds`: drop out-of-photo and non-finite taps, merge double taps, cap at 4, stable ids
  - [x] 3.2 `gridSeeds`: deterministic 8 x 3 grid inside a margin, options clamped
  - [x] 3.3 `seedToPixel`
  - _Requirements: 1.1-1.6_

- [x] 4. Scoring in `score.ts`
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/score.ts` (`maskStats`, `scoreMask` with `empty`/`too-small`/`too-large`/`background`/`seed-outside` messages); test `src/engine/shelf/score.test.ts` ("property: agrees with the vision helpers", "rejects empty, tiny, shelf-sized and off-seed masks with a reason", "penalises touching the image edge and low confidence", "property: ok results are in [0,1], finite, cover the seed and are deterministic"), file passes 6/6.
  - [x] 4.1 `maskStats` single pass (area, fraction, bbox)
  - [x] 4.2 `scoreMask` rejections (empty, too-small, too-large, background, seed-outside) with messages
  - [x] 4.3 score = solidity x edge factor x size factor x confidence, clamped to [0,1]
  - _Requirements: 2.2-2.8_

- [x] 5. NMS in `nms.ts`
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/nms.ts` (`maskOverlap`, `compareCandidates`, `rankCandidates`, `suppressDuplicates`, `NMS_DEFAULTS`); test `src/engine/shelf/nms.test.ts` ("property: matches a full-image IoU and is symmetric", "caps distinct products at four and reports the rest as over the cap", "property: partition, cap, separation, ranking, order independence, idempotence"), file passes 7/7.
  - [x] 5.1 `maskOverlap` (IoU and containment inside the bbox intersection)
  - [x] 5.2 `compareCandidates` / `rankCandidates` total order
  - [x] 5.3 `suppressDuplicates` greedy NMS with cap 4 and `overCap`
  - _Requirements: 3.1-3.5_

- [x] 6. Assembly and review
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/assemble.ts` (`assembleProduct` with `FaceAnchor.safeParse` and `NormPoint.array().min(3).safeParse`, `failedProduct`, `orderShelf`), `src/engine/shelf/review.ts` (`reviewShelf`, `awakenable`, `reviewComplete`); tests `src/engine/shelf/assemble.test.ts` ("builds a ready product with a schema-valid anchor and normalised polygon", "property: slots 0..n-1 in left-to-right order, a permutation of the input, input untouched"), file passes 3/3, and `src/engine/shelf/review.test.ts` ("confirms ready products, refuses failed and unknown ones, never mutates"), file passes 3/3.
  - [x] 6.1 `assembleProduct` with Zod validation of `FaceAnchor` and `NormPoint[]`; `failedProduct`
  - [x] 6.2 `orderShelf` left-to-right slots
  - [x] 6.3 `reviewShelf` reducer (confirm / reject / reset, refusals), `awakenable`, `reviewComplete`
  - _Requirements: 4.2-4.4, 6.1-6.7_

- [x] 7. Orchestration in `detect.ts`
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/detect.ts` (`detectShelfProducts` with `ShelfDeps.segmenter`, `deps.process ?? processMask`, `onProgress` scan/prepare counts, `VisionError('aborted')`); test `src/engine/shelf/detect.test.ts` ("property: segmenter failures on some seeds never break the products found by the others", "property: a product whose preparation throws becomes a failed entry; the others stay ready", "reports progress with real counts and does not modify the photo", "an aborted seance rejects with VisionError("aborted")"), file passes 11/11.
  - [x] 7.1 `detectShelfProducts` with injected `ShelfSegmenter` and optional `process` runner (default `processMask`)
  - [x] 7.2 Per-seed and per-product error isolation; abort and bad-image are the only rejections
  - [x] 7.3 Progress events with real counts
  - _Requirements: 2.1, 4.1, 5.1-5.4, 7.1-7.3_

- [x] 8. Fakes in `fakes.ts`: synthetic shelf scene and ground-truth segmenter with fault injection
  - Evidence (reconciled 2026-11-25): code `src/engine/shelf/fakes.ts` (`makeShelfScene`, `createFakeShelfSegmenter` with `failAt`); test `src/engine/shelf/detect.test.ts` ("finds up to four of six products, best scores first, and reports the rest as over the cap"), file passes 11/11.

- [x] 9. Tests (all executed, passing)
  - Evidence (reconciled 2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/shelf` ran 6 files, 37/37 passed: `seeds.test.ts` 7/7 ("property: bounded, separated, ordered subsequence of the input"), `score.test.ts` 6/6 ("prefers a compact product over a ragged spill of the same area"), `nms.test.ts` 7/7 ("property: does not mutate its input"), `assemble.test.ts` 3/3 ("turns each kind of unusable output into a labelled failure"), `review.test.ts` 3/3 ("refuses a fifth confirmation when a caller passes more than four ready products"), `detect.test.ts` 11/11 ("rejects a segmenter mask of the wrong size for that seed only"), all under `src/engine/shelf/`.
  - [x] 9.1 `seeds.test.ts`: examples + properties (grid bounds/ids/determinism, tap bounds/separation/subsequence, pixel range)
  - [x] 9.2 `score.test.ts`: every rejection reason, tap vs grid limit, compact beats ragged, edge and confidence penalties; properties (agreement with vision helpers, score range, seed coverage, determinism)
  - [x] 9.3 `nms.test.ts`: nested and duplicate examples, cap; properties (IoU equals full-image IoU, partition, cap, separation, ranking, order independence, idempotence, no mutation)
  - [x] 9.4 `assemble.test.ts`: ready product from real `processMask`, each failure code; `orderShelf` property
  - [x] 9.5 `review.test.ts`: refusals including `limit-reached`; property over random action sequences
  - [x] 9.6 `detect.test.ts`: tap mode (double tap, wall tap, duplicate taps, no taps), auto mode (cap with 6 products, progress, image untouched); properties on random shelves (correct products, segmenter faults, preparation faults); wrong-size mask, abort, malformed image

- [ ] 10. Not done (out of scope for this task)
  - [ ] 10.1 `npm run typecheck` on the new files (reviewer)
    - Not done (2026-11-25): no dated typecheck result for `src/engine/shelf/` in `docs/kirojournal.md`, `docs/_handoff/*.md` or this preamble (the preamble says `tsc` was not run).
  - [ ] 10.2 Browser wiring: `acquireSegmenter()` plus the vision worker runner as `ShelfDeps`, measured on a real shelf photo and a mid-range phone
    - Not done (2026-11-25): nothing outside `src/engine/shelf/` imports the module (no reference in `src/rituals/` or `src/workers/`); no recorded device measurement.
  - [ ] 10.3 UI: confirm/reject overlay on the shelf photo, shared multi-creature scene (screen and animator owners)
    - Not done (2026-11-25): no shelf screen or overlay exists under `src/rituals/`.
  - [ ] 10.4 Turning ready products into Product/Creature records (encode PNGs, /identify per product)
    - Not done (2026-11-25): no code converts `ShelfProductReady` into Product/Creature records or calls /identify.
  - [ ] 10.5 Optional MediaPipe object detector as a third seed source
    - Not done (2026-11-25): `seeds.ts` has only tap and grid seeds.
  - [ ] 10.6 Factual entry in `docs/kirojournal.md`; `docs/14_DECISIONS_AND_CHANGELOG.md` note on the segmenter-seeds deviation from docs/06 A12.2
    - Not done (2026-11-25): `docs/kirojournal.md` does not mention the shelf work; `docs/14` only lists Shelf Seance in the original stretch list (line 643).
