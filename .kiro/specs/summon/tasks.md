# Implementation Plan - Summon

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/16 ticked. After: 7/16 ticked.

- [ ] 1. Baseline audit of the vision engine against requirements
  - Read `src/engine/vision/*.ts`, `src/workers/vision.worker.ts`, `shared/offline/identify.ts` and map each acceptance criterion to existing code or a gap
  - Record gaps as follow-up tasks; do not rewrite working code
  - _Requirements: 1, 2, 3, 4, 5_
  - Not done (2026-11-25): no recorded audit that maps each acceptance criterion to code or a gap exists in the repo; this reconciliation checked tasks, not acceptance criteria one by one.

- [x] 2. Review and extend tests for frame quality and capture
  - Evidence (reconciled 2026-11-25): code `src/engine/vision/quality.ts`, `src/engine/vision/capture.ts`; test `src/engine/vision/quality.test.ts` ("selectSharpest picks the sharp frame out of a burst of blurred ones"), file passes 8/8; `src/engine/vision/capture.test.ts` ("prompt -> requesting -> granted -> (stop) prompt"), file passes 18/18.
  - Tests present at time of writing: `src/engine/vision/quality.test.ts`, `src/engine/vision/capture.test.ts`; read them first and add only missing cases
  - [x] 2.1 `quality.test.ts`: laplacian variance on synthetic images, `assessFrame` issue flags, `selectSharpest` picks the max
    - Evidence (reconciled 2026-11-25): code `src/engine/vision/quality.ts`; test `src/engine/vision/quality.test.ts` ("flags dark and bright frames and penalises them in ranking"), file passes 8/8.
    - _Requirements: 1.5_
  - [x] 2.2 `capture.test.ts`: `classifyCameraError` for each `CameraFailureCode`, `cameraSupportFailure` on insecure context, `fitWithin` preserves aspect and never exceeds `MAX_WORKING_PX`, camera state machine transitions
    - Evidence (reconciled 2026-11-25): code `src/engine/vision/capture.ts`; test `src/engine/vision/capture.test.ts` ("maps DOMException names to a status with a recovery hint"), file passes 18/18.
    - _Requirements: 1.2, 1.3_

- [ ] 3. Review and extend mask, polygon and anchor property tests
  - Partial (2026-11-25): done: 3.1 (`src/engine/vision/anchor.test.ts`); missing: the uncovered parts of 3.2 and 3.3 below.
  - Present: `anchor.test.ts`, `mask.test.ts`, `polygon.test.ts`, `floodfill.test.ts`, `colors.test.ts`, `pipeline.test.ts`, `prompts.test.ts`
  - [x] 3.1 `anchor.test.ts`: fast-check that random non-empty masks give an anchor inside [0,1] and inside the foreground; `anchorInsideMask` agrees
    - Evidence (reconciled 2026-11-25): code `src/engine/vision/anchor.ts`; test `src/engine/vision/anchor.test.ts` ("property: always inside the mask, schema-valid and deterministic for random blobby masks"), file passes 6/6.
    - _Requirements: 5.1, 5.4_
  - [ ] 3.2 `mask.test.ts` and `polygon.test.ts`: dimensions preserved, empty mask rejected by `hasForeground`, polygon closed and finite
    - Partial (2026-11-25): done: dimensions preserved (`src/engine/vision/mask.test.ts`, "resampleFloatToMask thresholds and keeps dimensions", 18/18) and contour closes (`src/engine/vision/polygon.test.ts`, "contour of a rectangle walks only boundary pixels and closes", 5/5); missing: no test calls `hasForeground` (`src/engine/vision/process.ts`), and no explicit finiteness assertion on the polygon.
    - _Requirements: 2.2, 3.1_
  - [ ] 3.3 `pipeline.test.ts`: `processMask` stage callbacks fire in order refine/extract/anchor; `resultBuffers` returns transferable buffers
    - Partial (2026-11-25): done: stage order including refine/extract/anchor is asserted through `runSummonPipeline` (which calls `processMask` inline) in `src/engine/vision/pipeline.test.ts` ("reports each named stage in order with monotonic progress, ending at 1"), file passes 11/11; missing: no direct `processMask` callback test and no test of `resultBuffers` (`src/engine/vision/process.ts`).
    - _Requirements: 2.6, 3.1_

- [ ] 4. Segmentation fallback behaviour
  - Test that `createSegmenter('auto')` falls back to flood-fill when MediaPipe creation rejects (inject a failing loader) and reports the `SegmentBackend`
  - Files: `src/engine/vision/segment.ts`, `src/engine/vision/segment.test.ts` (create; absent on 2026-11-25)
  - _Requirements: 2.1, 2.5_
  - Partial (2026-11-25): done: fallback code in `src/engine/vision/segment.ts`; the behaviour is tested in `src/engine/vision/pipeline.test.ts` ("createSegmenter('floodfill') never touches MediaPipe; 'auto' falls back with a reason when it cannot load", using unreachable model URLs), file passes 11/11; missing: `src/engine/vision/segment.test.ts` does not exist and no test injects a failing loader.

- [x] 5. Identity pipeline integration
  - Evidence (reconciled 2026-11-25): code `src/rituals/summon/state/useSummon.ts` (`spirit.identify(toIdentifyRequest(...))`, offline label in `src/rituals/summon/components/SpecimenLabel.tsx`; the face anchor is the measured one and off-product moves are refused by `faceOnProduct` in `src/rituals/summon/lib/draft.ts`, model anchors are not used); test `shared/offline/offline.test.ts` ("identify"), file passes 60/60; `src/rituals/summon/lib/draft.test.ts` ("offline answers are tagged offline and choose the personality from the category"), file passes 14/14.
  - Wire SummonPage to send a <= 512px crop through `spirit.identify` (`src/services/spirit.ts`, exists; build the request with `toIdentifyRequest`), validate with `ProductIdentity`, fall back to `offlineIdentify` with a visible "offline" label
  - Clamp model-supplied face anchors via `anchorInsideMask`
  - Files: `src/rituals/summon/SummonPage.tsx`, `shared/schemas.ts` (read-only unless additive), `shared/offline/identify.ts`
  - Tests: extend `shared/offline/offline.test.ts` (it already has three `offlineIdentify` cases) - output always parses as `ProductIdentity`
  - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6, 5.4_

- [ ] 5.1 Persist product and handle write failure
  - Use `putBlob`/`newId` from `src/services/db.ts`; show an error and do not report success if the write throws
  - Test with a failing Dexie stub in `src/services/db.test.ts` (create; node + fake-indexeddb only if already a dependency, otherwise inject a store interface)
  - _Requirements: 3.2, 3.3_
  - Partial (2026-11-25): done: `save` in `src/rituals/summon/state/useSummon.ts` uses `putBlob`/`newId`, deletes written blobs and dispatches `save-failed` on a throw (no success toast, no navigation), and `src/rituals/summon/components/StageActions.tsx` shows an `ErrorState` with retry; missing: `src/services/db.test.ts` does not exist and no test exercises a failing write on this path.

- [x] 6. Build the Summon page states
  - Evidence (reconciled 2026-11-25): code `src/rituals/summon/SummonPage.tsx` with `src/rituals/summon/components/{SummonStage,StageActions,ControlsPanel,SpecimenLabel}.tsx` (RitualLoader steps, ErrorState, PermissionState with upload fallback, disabledReason on CTAs, desktop grid and mobile column); test `src/rituals/summon/state/machine.test.ts` ("walks the happy path and only then allows saving"), file passes 4/4. Layouts not checked in a browser in this job.
  - Initial, loading, processing (five stages, real progress), success, error, empty, disabled, permission-denied; desktop and mobile layouts
  - Reuse `src/components/ui/` primitives and tokens; no new design system
  - Files: `src/rituals/summon/SummonPage.tsx` (+ sibling components in the same folder)
  - _Requirements: 6.1, 6.4_

- [ ] 6.1 Ritual visuals and reduced motion
  - Smoke lift-off into `/possess/:creatureId`; reduced-motion fade; decorative failure must not drop the asset
  - _Requirements: 6.2, 6.3_
  - Partial (2026-11-25): done: `src/rituals/summon/hooks/useLiftOff.ts` (GSAP lift-off, 0.3 s reduced-motion cross-fade, completes immediately when refs are missing, wall-clock guard, Esc/Skip) and save navigates to `/possess/:id` (`src/rituals/summon/state/useSummon.ts`); missing: no test for the lift-off or the failure path, and no recorded browser check.

- [x]* 7. Summon by Scream (stretch)
  - Evidence (reconciled 2026-11-25): code `src/engine/interactions/scream.ts`, `src/components/interactions/ScreamButton.tsx`, wired in `src/rituals/summon/components/StageActions.tsx` next to the ordinary button; test `src/engine/interactions/scream.test.ts` ("two claps 1 s apart are one summon (cooldown 2 s); 2.5 s apart are two"), file passes 43/43. Not tested on a real microphone (`docs/_handoff/FEATURE-PROPOSALS.md`).
  - Web Audio `AnalyserNode` loudness trigger with explicit mic permission and cooldown; the ordinary button stays
  - _Requirements: 6.5_

- [ ] 8. Visual and accessibility verification
  - `node scripts/shot.mjs summon scratch/shots/summon.png` and `--mobile`, `--reduced-motion`; inspect each PNG
  - Playwright MCP (once configured and the shared dev server allows): permission-denied path, upload path
  - Record actual observations in `docs/kirojournal.md`
  - _Requirements: 6_
  - Not done (2026-11-25): no dated screenshot or Playwright observation for `/summon` is recorded in `docs/kirojournal.md` or `docs/_handoff/*.md`.

- [ ] 9. Run the checks
  - `npx vitest run src/engine/vision shared/offline`, then `npm run typecheck`, then `npm run lint`; report exact results
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/vision shared/offline src/rituals/summon` passed 14 files, 171/171 tests; typecheck and lint were not run in this job.
