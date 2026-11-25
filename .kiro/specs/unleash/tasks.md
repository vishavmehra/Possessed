# Implementation Plan - Unleash

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/11 ticked. After: 3/11 ticked.

- [ ] 1. Baseline audit
  - Partial (2026-11-25): done: this reconciliation mapped every task to `src/engine/reel/*`, `shared/offline/script.ts` and the now-real `src/rituals/unleash/UnleashPage.tsx`; the two finished formats are Roast Battle and Product Confession (`src/rituals/unleash/reelOps.test.ts` "exactly two formats are ready; every other one says why", 10/10); missing: a per-acceptance-criterion gap list was not written down.
  - Map acceptance criteria to `src/engine/reel/*`, `shared/offline/script.ts`, `src/rituals/unleash/UnleashPage.tsx`; list gaps; confirm which two formats are complete
  - _Requirements: 1-6_

- [x] 2. Frame-count and timing properties
  - Evidence (reconciled 2026-11-25): code `src/engine/reel/timing.ts`; test `src/engine/reel/timing.test.ts` ("scenes are contiguous and the end card follows the last scene"), file passes 31/31 (fps drawn from 24, 25, 30, 60; frame count, strictly increasing frame times and non-overlapping transitions are separate properties in the same file). `src/engine/reel/timing.invariants.test.ts` passes 2/2.
  - Extend `src/engine/reel/timing.test.ts`: fast-check duration in [15,30], fps in {24,30,60} -> `frameCount` equals FPS x duration (exact rule documented in code), `frameTimeMs` strictly increasing, scene durations sum to total, transitions do not overlap scenes
  - _Requirements: 3.2, 2.5_

- [ ] 3. Renderer determinism
  - Partial (2026-11-25): done: identical draw calls for the same `tMs` and captions inside `CAPTION_MAX_W` (`src/engine/reel/renderer.test.ts` "draws the identical call sequence for the same t, regardless of history", "every caption page fits the safe width at the chosen font size", 21/21); missing: no test that a missing creature asset draws a placeholder, and no `CAPTION_CENTER_Y` assertion.
  - Extend `src/engine/reel/renderer.test.ts`: same plan and `tMs` give identical recorded draw calls on a fake context; missing creature asset draws a placeholder; captions inside the safe area (`CAPTION_MAX_W`, `CAPTION_CENTER_Y`)
  - _Requirements: 3.1, 3.3, 3.4_

- [ ] 4. Audio plan
  - Partial (2026-11-25): done: music events inside the reel and deterministic for a seed, dialogue only where an `AudioBuffer` exists (`src/engine/reel/audioPlan.test.ts` "is deterministic and ordered, with every note inside the reel", 6/6); missing: no assertion that dialogue events never overlap per speaker or that ducking windows cover each dialogue event (the test only checks the duck count).
  - Extend `src/engine/reel/audioPlan.test.ts`: dialogue events non-overlapping per speaker, ducking windows cover dialogue, music events within total duration, deterministic for a seed
  - _Requirements: 4.1_

- [ ] 5. Script generation and guardrails
  - Partial (2026-11-25): done: `offlineScript` parses as `ReelScript` with a 15..30 s total (`shared/offline/offline.test.ts` "script (all formats x hooks x languages)", 60/60); the page calls `spirit.script` once per hook (`src/rituals/unleash/useUnleash.ts`), labels offline scripts (`components/ScriptPanel.tsx`), guards edited and sample lines (`reelOps.ts` `guardScript`, `reelOps.test.ts` 10/10) and gates export on `requiresHumanApproval(brand, 'reel')` (`components/OutputPanels.tsx` approval switch); missing: the offline test does not run `checkText(..., { mode: 'marketing' })` over every text field of the raw `offlineScript` output.
  - Extend `shared/offline/offline.test.ts`: `offlineScript` parses as `ReelScript` for every format x hook x language, total within 15..30 s, every text field passes `checkText(..., { mode: 'marketing' })`
  - Wire `spirit.script` (`src/services/spirit.ts`, exists), one bounded repair, labelled offline fallback, brand approval gate (`requiresHumanApproval(brand, 'reel')`)
  - Files: `src/rituals/unleash/UnleashPage.tsx`, `shared/offline/script.ts`, `shared/guardrails/index.ts`
  - _Requirements: 1.3, 1.4, 2.1, 2.2, 2.3, 2.4_

- [ ] 6. Export validation
  - Partial (2026-11-25): done: `src/engine/reel/export.test.ts` (6/6) covers `unsupported` ("throws "unsupported" instead of producing a file when the encoder is missing"), `bad_options` (frame rate, size) and `invalid_output` (garbage and empty blobs); missing: node tests with injected encoder/muxer fakes for `cancelled` and `encode_failed`, and a test that cancel releases resources (these paths are only recorded as browser runs in `docs/_handoff/REEL.md`).
  - Review `src/engine/reel/export.ts`: unsupported detection before start, cancel releases resources, success only after validation; add tests with injected encoder/muxer fakes for each `ExportErrorCode`
  - Files: `src/engine/reel/export.ts`, `src/engine/reel/export.test.ts` (exists; extend)
  - _Requirements: 5.1, 5.2, 5.3, 5.4_

- [x] 6.1 Real export check (manual, recorded honestly)
  - Evidence (reconciled 2026-11-25): recorded result `docs/_handoff/REEL.md`, section "Real browser verification (Kiro pass, 2026-11-25 ~18:36-18:52 local)": Chrome 158 and Edge 158 on `/lab/reel`, Roast Battle (24.40 s, 732 frames) and Product Confession (23.60 s, 708 frames) x three hooks, 14/14 MP4s h264 + aac validated with ffprobe; code `src/engine/reel/export.ts`. Not repeated in this job; the export was through `/lab/reel`, not `/unleash`, and the files have no voice track.
  - In a supported browser export one reel per finished format, open the MP4, record browser version, duration, tracks and any problem; do not claim success otherwise
  - _Requirements: 5.2_

- [x] 7. Unleash page UI
  - Evidence (reconciled 2026-11-25): code `src/rituals/unleash/UnleashPage.tsx`, `useUnleash.ts`, `formats.ts`, `components/{SetupPanels,ScriptPanel,ReelStage,OutputPanels}.tsx` (format cards with `disabledReason`, hook comparison with per-hook retry, `ReelPreview` stage, export `Meter` with Cancel and Try again, loading/error/empty states, phone Tabs and desktop grid, `bumpPossession('reelExport')` after a validated export); test `src/rituals/unleash/reelOps.test.ts` ("exactly two formats are ready; every other one says why"), file passes 10/10. Not visually verified in this job (see task 9).
  - Brief with sensible defaults, format cards (unavailable formats marked), hook comparison, preview (`ReelPreview`), export progress with cancel/retry, states, desktop and mobile layouts; `bumpPossession('reelExport')` on success
  - Reuse `src/components/ui/` and tokens; respect reduced motion in UI chrome
  - _Requirements: 1, 5.5, 6.1_

- [ ]* 8. Shareable reel page (P1)
  - Not done (2026-11-25): no public reel route exists; `components/OutputPanels.tsx` shows a disabled button "Public reel pages are not built yet. Download the file to share it."
  - Public page with explicit privacy choice
  - _Requirements: 6.2_

- [ ] 9. Visual verification
  - Partial (2026-11-25): done: `docs/_handoff/REEL.md` records `/lab/reel` frames read from exported MP4s (captions, creatures, end card); missing: no recorded `/unleash` screenshots (desktop or `--mobile`) or observations. shot.mjs was not run in this job.
  - `node scripts/shot.mjs unleash scratch/shots/unleash.png` (+ `--mobile`) and `lab/reel`; inspect captions and creature framing; record observations
  - _Requirements: 3.3, 6.1_

- [ ] 10. Run the checks
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/reel shared/offline` gave 8 files, 136/136 tests passed; typecheck and lint were not run in this job.
  - `npx vitest run src/engine/reel shared/offline`, then `npm run typecheck`, `npm run lint`; report exact results
