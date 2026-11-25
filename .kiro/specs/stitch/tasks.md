# Implementation Plan - Stitch

All checkboxes are intentionally unchecked. Fusion engine code and tests exist from the overnight Claude Code build; tasks cover verification, gaps, integration and the Stitch page. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Verify file existence against the tree first.

## Code status (Claude Code audit, 2026-11-25)

Status column = what a Claude Code audit of the tree found on 2026-11-25. It is NOT Kiro evidence and no box below is ticked: tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`.

| Task | Status in the tree |
|---|---|
| 1 | Audit redone by Claude Code; Kiro still to run it as a spec task |
| 2, 4 | Tests exist (`cutPlan`, `geometry`, `seams`, `analysis`, `outline`, `table`, `persist`, `runFusion`; `src/engine/particles/seam.test.ts`); extend, do not recreate |
| 3 | Covered by `runFusion.test.ts` (deep-frozen parents, child shares nothing, failures leave parents intact); a separate `immutability.test.ts` is not needed |
| 5, 6 | Engine side done (`offlineFuse`, `spirit.fuse`, `runFusion` fallback labelled via `spirit.mode`); display-side guardrail and the "offline" label are page work |
| 7, 7.1, 8, 10 | Gap: `StitchPage.tsx` is a placeholder; `/lab/fusion`, `StitchSeam`, `Lightning` and `table.ts` exist as building blocks |
| 9 | Stretch: see the separate `collab-matchmaker` spec (`shared/matchmaker/`) |
| 11 | Not re-run by this audit |

- [ ] 1. Baseline audit of fusion engine vs requirements
  - Read `src/engine/fusion/*.ts`, `shared/offline/fuse.ts`, `src/rituals/stitch/StitchPage.tsx`; list gaps
  - _Requirements: 2, 3, 4_

- [ ] 2. Cut-plan and geometry properties
  - [ ] 2.1 Extend `src/engine/fusion/cutPlan.test.ts`: fast-check `buildCutPlan(hint, seed)` -> `validateCutPlan` ok; malformed plans (NaN, empty seam, proportion out of range) return errors without throwing; same seed same plan
    - _Requirements: 3.1, 3.2, 3.5_
  - [ ] 2.2 Extend `src/engine/fusion/geometry.test.ts`: closed polygon, >= 3 distinct vertices, finite, winding normalised
    - _Requirements: 3.1_

- [ ] 3. Parent immutability
  - Confirm `src/engine/fusion/runFusion.test.ts` (exists) deep-freezes parent creature/product inputs, runs the fuse + compose data path, and asserts no mutation and that failures leave parents intact
  - _Requirements: 3.4_

- [ ] 4. Seam animation invariants
  - Extend `src/engine/fusion/seams.test.ts` and `src/engine/particles/seam.test.ts`: stitch count visible is monotonic in progress, `threadPath` head stays on the seam, progress clamps to [0,1]
  - _Requirements: 4.2_

- [ ] 5. Concept generation and guardrails
  - Extend `shared/offline/offline.test.ts`: `offlineFuse` output parses as `FuseResponse`, three features, personality maps to a valid `PersonalityId`, text passes `checkText` for en/hinglish/hi
  - Wire the concept through `shared/guardrails/index.ts` before display; label `priceBand` as indicative
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [ ] 6. Spirit Router `/fuse` integration
  - Call `spirit.fuse` via `runFusion` (`src/services/spirit.ts`, exists); the router does the bounded repair and the client falls back to `offlineFuse`; show a visible "offline" label on fallback
  - Files: `src/rituals/stitch/StitchPage.tsx`, `shared/schemas.ts` (additive only)
  - _Requirements: 2.1, 2.2_

- [ ] 7. Operating table UI
  - Two slots with drag-and-drop plus click/keyboard alternative, validity messages (missing asset, same creature twice), lever, states (loading/error/empty/disabled), desktop and mobile layouts
  - Reuse `src/components/ui/` and tokens
  - _Requirements: 1, 5.4_

- [ ] 7.1 Orchestrated ritual timeline
  - One GSAP timeline: machinery, lightning (`src/engine/particles/bolt.ts`), merge, seams (`seam.ts`), reveal; reduced-motion variant; SFX via `src/engine/audio` honouring mute
  - _Requirements: 4.1, 4.3, 4.4_

- [ ] 8. Persist and display result
  - Create `Creature` (`isFusion: true`, two `parentCreatureIds`) and `Fusion` via `src/services/db.ts`; show in Crypt and Codex; `bumpPossession('fusion')`
  - _Requirements: 5.1, 5.2, 5.3_

- [ ]* 9. Collab Matchmaker (stretch)
  - Three pairing suggestions with reasons
  - _Requirements: 6.1_

- [ ] 10. Visual verification
  - `node scripts/shot.mjs stitch scratch/shots/stitch.png` (+ `--mobile`, `--reduced-motion`) and `lab/fusion`; inspect and record what was actually seen
  - _Requirements: 4, 5.4_

- [ ] 11. Run the checks
  - `npx vitest run src/engine/fusion src/engine/particles shared/offline`, then `npm run typecheck`, `npm run lint`; report exact results
