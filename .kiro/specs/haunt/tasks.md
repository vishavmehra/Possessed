# Implementation Plan - Haunt

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/12 ticked. After: 5/12 ticked.

- [ ] 1. Baseline audit
  - Map acceptance criteria to `src/engine/ar/*`, `shared/whispers/*`, `shared/offline/ask.ts`, `src/rituals/haunt/HauntPage.tsx`, `src/rituals/whispers/WhispersPage.tsx`; list gaps
  - _Requirements: 1-5_
  - Not done (2026-11-25): no saved criteria-to-code audit document exists; the per-task notes in this file are the current gap list.

- [x] 2. AR state machine and pose properties
  - Evidence (reconciled 2026-11-25): code `src/engine/ar/tracking.ts`, `src/engine/ar/pose.ts`; test `src/engine/ar/tracking.test.ts` ("property: presence always stays within [0,1] and only changes in the direction of the phase"), file passes 11/11; test `src/engine/ar/pose.test.ts` ("moves monotonically toward the target without overshooting and converges"), file passes 11/11.
  - Extend `src/engine/ar/tracking.test.ts` and `pose.test.ts`: fast-check event sequences keep `TrackState` valid (presence in [0,1], no NaN), lost then found re-emerges, `notRecognisedAfterMs` raises the hint exactly once; `smoothPoseToward` converges to the target for any dt >= 0
  - _Requirements: 1.3, 1.4_

- [ ] 2.1 Session lifecycle
  - Test `stop()` idempotent and safe while `start()` awaits permission (inject fake camera/controller); release of camera and listeners
  - Files: `src/engine/ar/session.ts`, `src/engine/ar/session.test.ts` (create; absent on 2026-11-25)
  - _Requirements: 1.5, 1.6_
  - Partial (2026-11-25): done: `src/engine/ar/session.ts` has an idempotent `stop()` (`disposed` guard), releases the stream, controller, renderer and listeners; missing: `src/engine/ar/session.test.ts` still does not exist, so none of this is tested.

- [x] 3. QR generation
  - Evidence (reconciled 2026-11-25): code `src/engine/ar/qr.ts`; test `src/engine/ar/qr.test.ts` ("generateHauntQr encodes the exact built URL"), file passes 21/21.
  - Extend `src/engine/ar/qr.test.ts`: route format, quiet zone, error-correction level, deterministic output for an id
  - _Requirements: 2.1_

- [ ] 4. Grounded Q&A
  - Wire the question UI: `sanitizeUserInput` -> `spirit.ask` (`src/services/spirit.ts`, exists) -> `AskResponse` parse -> `checkText` -> voice/captions; labelled `offlineAsk` fallback; text fallback when speech recognition is unavailable
  - Files: `src/rituals/haunt/HauntPage.tsx`, `shared/offline/ask.ts`, `shared/guardrails/index.ts`
  - Tests: extend `shared/offline/offline.test.ts` (no facts -> unknown answer; never contains a claim term; prompt-injection question does not change persona)
  - _Requirements: 3_
  - Partial (2026-11-25): done: `src/rituals/haunt/useAsk.ts` (request built by `buildAskRequest` in `lib.ts`, `spirit.ask`, `checkText` re-check, voice + captions), `src/rituals/haunt/TalkPanel.tsx` (offline answers labelled "Offline spirit", typed input when speech input is unsupported); `shared/offline/offline.test.ts` covers the no-facts case ("says "not on my label" and asks for human review when no fact matches"), 60/60; missing: in `offline.test.ts`, a prompt-injection question test and an explicit "never contains a claim term" assertion for `offlineAsk`.

- [x] 5. Whisper collection
  - Evidence (reconciled 2026-11-25): code `src/rituals/haunt/useAsk.ts` (`db.whispers.put` then `spirit.logWhisper`), `src/rituals/haunt/lib.ts`, `shared/whispers/scrub.ts`; test `shared/whispers/scrub.test.ts` ("never lets an Indian mobile number through, in any common format"), file passes 48/48; test `src/rituals/haunt/lib.test.ts` ("whisper keeps only whitelisted keys and scrubs PII"), file passes 10/10.
  - Store scrubbed questions per product (local Dexie first, the Worker `POST /whispers` through `spirit.logWhisper`, KV or memory); no identity fields; `isDemo` seeds labelled
  - Files: `src/services/db.ts` (`whispers` table), `shared/whispers/scrub.ts`
  - Tests: extend `shared/whispers/scrub.test.ts` with fast-check for PII patterns; counts equal stored records
  - _Requirements: 4.1, 4.3_

- [x] 6. Whispers dashboard
  - Evidence (reconciled 2026-11-25): code `src/rituals/whispers/WhispersPage.tsx`; test `src/rituals/whispers/view.test.ts` ("uses ?data= when valid, else live when any live row exists, else the labelled demo sample"), file passes 20/20; tests `shared/whispers/insights.test.ts` 32/32 and `shared/whispers/csv.test.ts` 13/13.
  - Topic clusters, gap suggestions with evidence counts (`summarizeWhispers`), CSV export (`csv.ts`), empty state, demo label, desktop and mobile
  - Files: `src/rituals/whispers/WhispersPage.tsx`
  - Tests: extend `shared/whispers/insights.test.ts`, `csv.test.ts`
  - _Requirements: 4.2, 4.4, 4.5, 4.6_

- [x] 7. Haunt page and non-AR fallback
  - Evidence (reconciled 2026-11-25): code `src/rituals/haunt/HauntPage.tsx`, `src/rituals/haunt/ShopperExperience.tsx`; test `src/rituals/haunt/lib.test.ts` ("the untracked overlay is labelled NOT tracking in words"), file passes 10/10. Caveat: `bumpPossession('haunt')` fires in `openCamera` only for the owner preview (`ShopperExperience.tsx`, `if (preview)`), not for public shoppers; states not checked in a browser in this job.
  - AR start/stop, permission-denied and unsupported states, tracking hints, public creature page with Q&A, reduced motion; `bumpPossession('haunt')` on AR start
  - Reuse `src/components/ui/` and tokens
  - _Requirements: 1.1, 1.2, 1.5, 5_

- [ ] 8. Real-device AR verification (manual, recorded honestly)
  - Print a label, run the AR flow on a phone, record device/browser/lighting and whether the creature stays anchored; if not, record the failure and decide the fallback (OPEN-007)
  - _Requirements: 1.2_
  - Not done (2026-11-25): no printed-label phone run is recorded; `docs/_handoff/AR.md` records only a headless Chromium fake-camera run and says "NOT verified on a real phone".

- [ ]* 9. Whisper Back (stretch)
  - Local-only last question with explicit consent and clear control
  - _Requirements: 4.7_
  - Partial (2026-11-25): done: `shared/whispers/whisperBack.ts` (local store, scrub, expiry, clear) with `shared/whispers/whisperBack.test.ts` 31/31; missing: no screen in `src/` uses it, so there is no consent prompt or clear-local control.

- [ ] 10. Visual verification
  - `node scripts/shot.mjs haunt/<id> scratch/shots/haunt.png`, `whispers scratch/shots/whispers.png` (+ `--mobile`); headless has no camera, which exercises the permission-denied state; record observations
  - _Requirements: 5_
  - Not done (2026-11-25): no dated screenshot observations of `/haunt/:id`, `/h/:id` or `/whispers` are recorded in `docs/kirojournal.md` or `docs/_handoff/`.

- [ ] 11. Run the checks
  - `npx vitest run src/engine/ar shared/whispers shared/offline shared/guardrails`, then `npm run typecheck`, `npm run lint`; report exact results
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/ar shared/whispers shared/offline shared/guardrails` passed 33/33 files, 896/896 tests (the path prefix also picks up `src/engine/arena`); two earlier wider runs each had one intermittent property failure (`src/engine/ar/labelKit.test.ts` "property: boxes in the safe area, no overlaps, marks in their bands, text never in the bleed"; `shared/guardrails/guardrails.property.test.ts` "safeText never contains a flagged sentence verbatim", seed 1973234353). typecheck and lint not run in this job.
