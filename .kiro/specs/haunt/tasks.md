# Implementation Plan - Haunt

All checkboxes are intentionally unchecked. AR, Whispers and offline Q&A code exists from the overnight Claude Code build; tasks cover verification, gaps, integration and pages. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Verify file existence against the tree first.

- [ ] 1. Baseline audit
  - Map acceptance criteria to `src/engine/ar/*`, `shared/whispers/*`, `shared/offline/ask.ts`, `src/rituals/haunt/HauntPage.tsx`, `src/rituals/whispers/WhispersPage.tsx`; list gaps
  - _Requirements: 1-5_

- [ ] 2. AR state machine and pose properties
  - Extend `src/engine/ar/tracking.test.ts` and `pose.test.ts`: fast-check event sequences keep `TrackState` valid (presence in [0,1], no NaN), lost then found re-emerges, `notRecognisedAfterMs` raises the hint exactly once; `smoothPoseToward` converges to the target for any dt >= 0
  - _Requirements: 1.3, 1.4_

- [ ] 2.1 Session lifecycle
  - Test `stop()` idempotent and safe while `start()` awaits permission (inject fake camera/controller); release of camera and listeners
  - Files: `src/engine/ar/session.ts`, `src/engine/ar/session.test.ts` (create)
  - _Requirements: 1.5, 1.6_

- [ ] 3. QR generation
  - Extend `src/engine/ar/qr.test.ts`: route format, quiet zone, error-correction level, deterministic output for an id
  - _Requirements: 2.1_

- [ ] 4. Grounded Q&A
  - Wire the question UI: `sanitizeUserInput` -> `/ask` (after the spirit-router spec) -> `AskResponse` parse -> `checkText` -> voice/captions; labelled `offlineAsk` fallback; text fallback when speech recognition is unavailable
  - Files: `src/rituals/haunt/HauntPage.tsx`, `shared/offline/ask.ts`, `shared/guardrails/index.ts`
  - Tests: extend `shared/offline/offline.test.ts` (no facts -> unknown answer; never contains a claim term; prompt-injection question does not change persona)
  - _Requirements: 3_

- [ ] 5. Whisper collection
  - Store scrubbed questions per product (local Dexie first, Worker D1 when the spirit-router spec lands); no identity fields; `isDemo` seeds labelled
  - Files: `src/services/db.ts` (`whispers` table), `shared/whispers/scrub.ts`
  - Tests: extend `shared/whispers/scrub.test.ts` with fast-check for PII patterns; counts equal stored records
  - _Requirements: 4.1, 4.3_

- [ ] 6. Whispers dashboard
  - Topic clusters, gap suggestions with evidence counts (`summarizeWhispers`), CSV export (`csv.ts`), empty state, demo label, desktop and mobile
  - Files: `src/rituals/whispers/WhispersPage.tsx`
  - Tests: extend `shared/whispers/insights.test.ts`, `csv.test.ts`
  - _Requirements: 4.2, 4.4, 4.5, 4.6_

- [ ] 7. Haunt page and non-AR fallback
  - AR start/stop, permission-denied and unsupported states, tracking hints, public creature page with Q&A, reduced motion; `bumpPossession('haunt')` on AR start
  - Reuse `src/components/ui/` and tokens
  - _Requirements: 1.1, 1.2, 1.5, 5_

- [ ] 8. Real-device AR verification (manual, recorded honestly)
  - Print a label, run the AR flow on a phone, record device/browser/lighting and whether the creature stays anchored; if not, record the failure and decide the fallback (OPEN-007)
  - _Requirements: 1.2_

- [ ]* 9. Whisper Back (stretch)
  - Local-only last question with explicit consent and clear control
  - _Requirements: 4.7_

- [ ] 10. Visual verification
  - `node scripts/shot.mjs haunt/<id> scratch/shots/haunt.png`, `whispers scratch/shots/whispers.png` (+ `--mobile`); headless has no camera, which exercises the permission-denied state; record observations
  - _Requirements: 5_

- [ ] 11. Run the checks
  - `npx vitest run src/engine/ar shared/whispers shared/offline shared/guardrails`, then `npm run typecheck`, `npm run lint`; report exact results
