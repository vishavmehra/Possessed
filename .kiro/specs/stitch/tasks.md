# Implementation Plan - Stitch

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/14 ticked. After: 9/14 ticked.

- [ ] 1. Baseline audit of fusion engine vs requirements
  - Partial (2026-11-25): done: this reconciliation mapped every task to `src/engine/fusion/*`, `shared/offline/fuse.ts` and the now-real `src/rituals/stitch/StitchPage.tsx`, and updated the baseline in `requirements.md`; missing: a per-acceptance-criterion gap list (requirements 2, 3, 4) was not written down.
  - Read `src/engine/fusion/*.ts`, `shared/offline/fuse.ts`, `src/rituals/stitch/StitchPage.tsx`; list gaps
  - _Requirements: 2, 3, 4_

- [x] 2. Cut-plan and geometry properties
  - Evidence (reconciled 2026-11-25): code `src/engine/fusion/cutPlan.ts`, `src/engine/fusion/geometry.ts`; tests in 2.1 and 2.2 below, both files pass (41/41 and 8/8).
  - [x] 2.1 Extend `src/engine/fusion/cutPlan.test.ts`: fast-check `buildCutPlan(hint, seed)` -> `validateCutPlan` ok; malformed plans (NaN, empty seam, proportion out of range) return errors without throwing; same seed same plan
    - Evidence (reconciled 2026-11-25): code `src/engine/fusion/cutPlan.ts`; test `src/engine/fusion/cutPlan.test.ts` ("random corruption of a valid plan is always rejected or still geometrically valid (never throws)"), file passes 41/41. Also `src/engine/fusion/cutPlan.invariants.test.ts` ("any hint + seed: schema-valid, accepted by validateCutPlan, no fallback"), 3/3.
    - _Requirements: 3.1, 3.2, 3.5_
  - [x] 2.2 Extend `src/engine/fusion/geometry.test.ts`: closed polygon, >= 3 distinct vertices, finite, winding normalised
    - Evidence (reconciled 2026-11-25): code `src/engine/fusion/geometry.ts`; test `src/engine/fusion/geometry.test.ts` ("closedness rejects degenerate rings"), file passes 8/8.
    - _Requirements: 3.1_

- [x] 3. Parent immutability
  - Evidence (reconciled 2026-11-25): code `src/engine/fusion/runFusion.ts`; test `src/engine/fusion/runFusion.test.ts` ("never mutates or aliases the parents (they are deep-frozen: any write would throw) and the child owns its data"), file passes 15/15.
  - Confirm `src/engine/fusion/runFusion.test.ts` (exists) deep-freezes parent creature/product inputs, runs the fuse + compose data path, and asserts no mutation and that failures leave parents intact
  - _Requirements: 3.4_

- [x] 4. Seam animation invariants
  - Evidence (reconciled 2026-11-25): code `src/engine/fusion/seams.ts`; test `src/engine/fusion/seams.test.ts` ("thread path: vertex count monotone, head on the path, full path at 1, nothing at 0"), file passes 9/9. `src/engine/particles/seam.test.ts` passes 5/5.
  - Extend `src/engine/fusion/seams.test.ts` and `src/engine/particles/seam.test.ts`: stitch count visible is monotonic in progress, `threadPath` head stays on the seam, progress clamps to [0,1]
  - _Requirements: 4.2_

- [ ] 5. Concept generation and guardrails
  - Partial (2026-11-25): done: `offlineFuse` output parses as `FuseResponse` (`shared/offline/offline.test.ts` "fuse", 60/60), the client guards fuse output with `guardFuse` (`src/services/spirit.ts`, `shared/offline/guarded.ts`), the page shows price bands only as tier labels (`safePriceBand` in `src/rituals/stitch/model.ts`, tested in `model.test.ts`); missing: the offline test does not assert exactly three features, a valid `PersonalityId`, or `checkText` passing for en/hinglish/hi.
  - Extend `shared/offline/offline.test.ts`: `offlineFuse` output parses as `FuseResponse`, three features, personality maps to a valid `PersonalityId`, text passes `checkText` for en/hinglish/hi
  - Wire the concept through `shared/guardrails/index.ts` before display; label `priceBand` as indicative
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 6. Spirit Router `/fuse` integration
  - Evidence (reconciled 2026-11-25): code `src/rituals/stitch/data.ts` (calls `runFusion`), `src/rituals/stitch/model.ts` (`spiritBadge`, shown in `Panels.tsx`); test `src/rituals/stitch/model.test.ts` ("labels every spirit mode, offline with its note"), file passes 5/5; `src/engine/fusion/runFusion.test.ts` ("default deps: the real Spirit client answers (labelled offline when the router is unreachable) and the real blend runs"), 15/15.
  - Call `spirit.fuse` via `runFusion` (`src/services/spirit.ts`, exists); the router does the bounded repair and the client falls back to `offlineFuse`; show a visible "offline" label on fallback
  - Files: `src/rituals/stitch/StitchPage.tsx`, `shared/schemas.ts` (additive only)
  - _Requirements: 2.1, 2.2_

- [x] 7. Operating table UI
  - Evidence (reconciled 2026-11-25): code `src/rituals/stitch/StitchPage.tsx` (slot wells, picker sheet and tap path in `Shelf.tsx`, drag as enhancement, refusal notices, lever with `disabledReason`, loading/error/empty states, desktop 3-column grid and phone Tabs layout); test `src/rituals/stitch/model.test.ts` ("places, refuses the same soul or product twice, refuses missing cutouts and unknown ids"), file passes 5/5. Not visually verified in this job (see task 10).
  - Two slots with drag-and-drop plus click/keyboard alternative, validity messages (missing asset, same creature twice), lever, states (loading/error/empty/disabled), desktop and mobile layouts
  - Reuse `src/components/ui/` and tokens
  - _Requirements: 1, 5.4_

- [x] 7.1 Orchestrated ritual timeline
  - Evidence (reconciled 2026-11-25): code `src/rituals/stitch/timeline.ts` (one GSAP master timeline, `calm` variant for reduced motion, sound cues played through `useSfx` in `StitchPage.tsx`); test `src/rituals/stitch/timeline.test.ts` ("seek is idempotent (Skip lands on the same state from anywhere)"; the `it.each` "plays every beat once, in order (calm=%s)" also runs the reduced-motion `calm=true` case), file passes 6/6.
  - One GSAP timeline: machinery, lightning (`src/engine/particles/bolt.ts`), merge, seams (`seam.ts`), reveal; reduced-motion variant; SFX via `src/engine/audio` honouring mute
  - _Requirements: 4.1, 4.3, 4.4_

- [x] 8. Persist and display result
  - Evidence (reconciled 2026-11-25): code `src/engine/fusion/persist.ts`, `src/engine/fusion/runFusion.ts` (`isFusion: true`, `parentCreatureIds`), `bumpPossession('fusion')` in `src/rituals/stitch/StitchPage.tsx`, "Fused" marks in `src/rituals/crypt/CryptShelf.tsx` and `src/rituals/codex/CodexCard.tsx`; test `src/engine/fusion/persist.test.ts` ("writes blobs, product, creature, fusion in that order"), file passes 4/4.
  - Create `Creature` (`isFusion: true`, two `parentCreatureIds`) and `Fusion` via `src/services/db.ts`; show in Crypt and Codex; `bumpPossession('fusion')`
  - _Requirements: 5.1, 5.2, 5.3_

- [ ]* 9. Collab Matchmaker (stretch)
  - Partial (2026-11-25): done: pairing logic `shared/matchmaker/index.ts` with `shared/matchmaker/matchmaker.test.ts` ("returns exactly 3 distinct pairings of distinct demo creatures"), 26/26; missing: no screen under `src/` imports the matchmaker, so no suggestions are shown in Stitch.
  - Three pairing suggestions with reasons
  - _Requirements: 6.1_

- [ ] 10. Visual verification
  - Partial (2026-11-25): done: `docs/_handoff/FUSION.md` ("Verified in a real browser (`/lab/fusion`, headless Chromium, router offline)") records a `/lab/fusion` run; missing: no recorded `/stitch` screenshots (desktop, `--mobile`, `--reduced-motion`) or observations in `docs/kirojournal.md` or `docs/_handoff/`. shot.mjs was not run in this job.
  - `node scripts/shot.mjs stitch scratch/shots/stitch.png` (+ `--mobile`, `--reduced-motion`) and `lab/fusion`; inspect and record what was actually seen
  - _Requirements: 4, 5.4_

- [ ] 11. Run the checks
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/fusion src/engine/particles shared/offline` gave 13 files, 172/172 tests passed; typecheck and lint were not run in this job.
  - `npx vitest run src/engine/fusion src/engine/particles shared/offline`, then `npm run typecheck`, `npm run lint`; report exact results
