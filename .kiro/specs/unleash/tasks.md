# Implementation Plan - Unleash

All checkboxes are intentionally unchecked. The reel engine exists from the overnight Claude Code build; tasks cover verification, missing tests, integration and the page. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Verify file existence against the tree first.

- [ ] 1. Baseline audit
  - Map acceptance criteria to `src/engine/reel/*`, `shared/offline/script.ts`, `src/rituals/unleash/UnleashPage.tsx`; list gaps; confirm which two formats are complete
  - _Requirements: 1-6_

- [ ] 2. Frame-count and timing properties
  - Extend `src/engine/reel/timing.test.ts`: fast-check duration in [15,30], fps in {24,30,60} -> `frameCount` equals FPS x duration (exact rule documented in code), `frameTimeMs` strictly increasing, scene durations sum to total, transitions do not overlap scenes
  - _Requirements: 3.2, 2.5_

- [ ] 3. Renderer determinism
  - Extend `src/engine/reel/renderer.test.ts`: same plan and `tMs` give identical recorded draw calls on a fake context; missing creature asset draws a placeholder; captions inside the safe area (`CAPTION_MAX_W`, `CAPTION_CENTER_Y`)
  - _Requirements: 3.1, 3.3, 3.4_

- [ ] 4. Audio plan
  - Extend `src/engine/reel/audioPlan.test.ts`: dialogue events non-overlapping per speaker, ducking windows cover dialogue, music events within total duration, deterministic for a seed
  - _Requirements: 4.1_

- [ ] 5. Script generation and guardrails
  - Extend `shared/offline/offline.test.ts`: `offlineScript` parses as `ReelScript` for every format x hook x language, total within 15..30 s, every text field passes `checkText(..., { mode: 'marketing' })`
  - Wire `/script` (after the spirit-router spec), one bounded repair, labelled offline fallback, brand approval gate (`requiresHumanApproval(brand, 'reel')`)
  - Files: `src/rituals/unleash/UnleashPage.tsx`, `shared/offline/script.ts`, `shared/guardrails/index.ts`
  - _Requirements: 1.3, 1.4, 2.1, 2.2, 2.3, 2.4_

- [ ] 6. Export validation
  - Review `src/engine/reel/export.ts`: unsupported detection before start, cancel releases resources, success only after validation; add tests with injected encoder/muxer fakes for each `ExportErrorCode`
  - Files: `src/engine/reel/export.ts`, `src/engine/reel/export.test.ts` (create)
  - _Requirements: 5.1, 5.2, 5.3, 5.4_

- [ ] 6.1 Real export check (manual, recorded honestly)
  - In a supported browser export one reel per finished format, open the MP4, record browser version, duration, tracks and any problem; do not claim success otherwise
  - _Requirements: 5.2_

- [ ] 7. Unleash page UI
  - Brief with sensible defaults, format cards (unavailable formats marked), hook comparison, preview (`ReelPreview`), export progress with cancel/retry, states, desktop and mobile layouts; `bumpPossession('reelExport')` on success
  - Reuse `src/components/ui/` and tokens; respect reduced motion in UI chrome
  - _Requirements: 1, 5.5, 6.1_

- [ ]* 8. Shareable reel page (P1)
  - Public page with explicit privacy choice
  - _Requirements: 6.2_

- [ ] 9. Visual verification
  - `node scripts/shot.mjs unleash scratch/shots/unleash.png` (+ `--mobile`) and `lab/reel`; inspect captions and creature framing; record observations
  - _Requirements: 3.3, 6.1_

- [ ] 10. Run the checks
  - `npx vitest run src/engine/reel shared/offline`, then `npm run typecheck`, `npm run lint`; report exact results (note the scratch `tmp_print.test.ts` is not part of this spec)
