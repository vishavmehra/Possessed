# Implementation Plan - Summon

All checkboxes are intentionally unchecked. Engine code already exists from the overnight Claude Code build; these tasks cover verification, missing tests, integration and the page. Tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`. Verify file existence against the tree before starting (the repo changes quickly).

## Code status (Claude Code audit, 2026-11-25)

Status column = what a Claude Code audit of the tree found on 2026-11-25. It is NOT Kiro evidence and no box below is ticked: tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`.

| Task | Status in the tree |
|---|---|
| 1 | Audit redone by Claude Code; Kiro still to run it as a spec task |
| 2, 3 | Tests exist (`quality`, `capture`, `anchor`, `mask`, `polygon`, `floodfill`, `colors`, `pipeline`, `prompts`); extend, do not recreate |
| 4 | Gap: no `segment.test.ts`; the fallback path is only exercised inside `pipeline.test.ts` |
| 5 | Engine side done (`toIdentifyRequest`, `spirit.identify`, `offlineIdentify`, anchor clamping); page wiring is a gap (placeholder page) |
| 5.1 | Gap: no `src/services/db.test.ts` |
| 6, 6.1, 8 | Gap: `SummonPage.tsx` is a placeholder; `/lab/vision` is the only visual surface |
| 7 | Building blocks exist (`scream.ts`, `ScreamButton`, `useScreamTrigger`); not wired into Summon |
| 9 | Not re-run by this audit |

- [ ] 1. Baseline audit of the vision engine against requirements
  - Read `src/engine/vision/*.ts`, `src/workers/vision.worker.ts`, `shared/offline/identify.ts` and map each acceptance criterion to existing code or a gap
  - Record gaps as follow-up tasks; do not rewrite working code
  - _Requirements: 1, 2, 3, 4, 5_

- [ ] 2. Review and extend tests for frame quality and capture
  - Tests present at time of writing: `src/engine/vision/quality.test.ts`, `src/engine/vision/capture.test.ts`; read them first and add only missing cases
  - [ ] 2.1 `quality.test.ts`: laplacian variance on synthetic images, `assessFrame` issue flags, `selectSharpest` picks the max
    - _Requirements: 1.5_
  - [ ] 2.2 `capture.test.ts`: `classifyCameraError` for each `CameraFailureCode`, `cameraSupportFailure` on insecure context, `fitWithin` preserves aspect and never exceeds `MAX_WORKING_PX`, camera state machine transitions
    - _Requirements: 1.2, 1.3_

- [ ] 3. Review and extend mask, polygon and anchor property tests
  - Present: `anchor.test.ts`, `mask.test.ts`, `polygon.test.ts`, `floodfill.test.ts`, `colors.test.ts`, `pipeline.test.ts`, `prompts.test.ts`
  - [ ] 3.1 `anchor.test.ts`: fast-check that random non-empty masks give an anchor inside [0,1] and inside the foreground; `anchorInsideMask` agrees
    - _Requirements: 5.1, 5.4_
  - [ ] 3.2 `mask.test.ts` and `polygon.test.ts`: dimensions preserved, empty mask rejected by `hasForeground`, polygon closed and finite
    - _Requirements: 2.2, 3.1_
  - [ ] 3.3 `pipeline.test.ts`: `processMask` stage callbacks fire in order refine/extract/anchor; `resultBuffers` returns transferable buffers
    - _Requirements: 2.6, 3.1_

- [ ] 4. Segmentation fallback behaviour
  - Test that `createSegmenter('auto')` falls back to flood-fill when MediaPipe creation rejects (inject a failing loader) and reports the `SegmentBackend`
  - Files: `src/engine/vision/segment.ts`, `src/engine/vision/segment.test.ts` (create; absent on 2026-11-25)
  - _Requirements: 2.1, 2.5_

- [ ] 5. Identity pipeline integration
  - Wire SummonPage to send a <= 512px crop through `spirit.identify` (`src/services/spirit.ts`, exists; build the request with `toIdentifyRequest`), validate with `ProductIdentity`, fall back to `offlineIdentify` with a visible "offline" label
  - Clamp model-supplied face anchors via `anchorInsideMask`
  - Files: `src/rituals/summon/SummonPage.tsx`, `shared/schemas.ts` (read-only unless additive), `shared/offline/identify.ts`
  - Tests: extend `shared/offline/offline.test.ts` (it already has three `offlineIdentify` cases) - output always parses as `ProductIdentity`
  - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6, 5.4_

- [ ] 5.1 Persist product and handle write failure
  - Use `putBlob`/`newId` from `src/services/db.ts`; show an error and do not report success if the write throws
  - Test with a failing Dexie stub in `src/services/db.test.ts` (create; node + fake-indexeddb only if already a dependency, otherwise inject a store interface)
  - _Requirements: 3.2, 3.3_

- [ ] 6. Build the Summon page states
  - Initial, loading, processing (five stages, real progress), success, error, empty, disabled, permission-denied; desktop and mobile layouts
  - Reuse `src/components/ui/` primitives and tokens; no new design system
  - Files: `src/rituals/summon/SummonPage.tsx` (+ sibling components in the same folder)
  - _Requirements: 6.1, 6.4_

- [ ] 6.1 Ritual visuals and reduced motion
  - Smoke lift-off into `/possess/:creatureId`; reduced-motion fade; decorative failure must not drop the asset
  - _Requirements: 6.2, 6.3_

- [ ]* 7. Summon by Scream (stretch)
  - Web Audio `AnalyserNode` loudness trigger with explicit mic permission and cooldown; the ordinary button stays
  - _Requirements: 6.5_

- [ ] 8. Visual and accessibility verification
  - `node scripts/shot.mjs summon scratch/shots/summon.png` and `--mobile`, `--reduced-motion`; inspect each PNG
  - Playwright MCP (once configured and the shared dev server allows): permission-denied path, upload path
  - Record actual observations in `docs/kirojournal.md`
  - _Requirements: 6_

- [ ] 9. Run the checks
  - `npx vitest run src/engine/vision shared/offline`, then `npm run typecheck`, then `npm run lint`; report exact results
