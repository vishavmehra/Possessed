# Implementation Plan - Possess

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/17 ticked. After: 12/17 ticked.

- [ ] 1. Baseline audit
  - Map each acceptance criterion to `shared/personalities.ts`, `shared/personalityPrompts.ts`, `src/engine/rig/*`, `src/engine/voice/*`; list gaps; do not rewrite working code
  - _Requirements: 1-6_
  - Not done (2026-11-25): no recorded audit that maps each acceptance criterion to code or a gap exists in the repo; this reconciliation checked tasks, not acceptance criteria one by one.

- [x] 2. Rig mesh invariants
  - Evidence (reconciled 2026-11-25): code `src/engine/rig/mesh.ts`; test `src/engine/rig/mesh.test.ts` ("returns to the rest pose with zero params (reset)"), file passes 12/12.
  - [x] 2.1 Extend `src/engine/rig/mesh.test.ts`: fast-check random `DeformParams` within `DEFORM_RANGES` -> no flipped triangles, area within `AREA_TOLERANCE`, finite vertices; reset equals rest
    - Evidence (reconciled 2026-11-25): code `src/engine/rig/mesh.ts`; test `src/engine/rig/mesh.test.ts` ("returns to the rest pose with zero params (reset)"), file passes 12/12.
    - _Requirements: 1.2, 1.3_
  - [x] 2.2 Degenerate input test: empty/null alpha mask -> valid fallback mesh (`buildRigMesh(null, aspect)`)
    - Evidence (reconciled 2026-11-25): code `src/engine/rig/mesh.ts`; test `src/engine/rig/mesh.test.ts` ("falls back to a full rectangle for an empty mask instead of an empty mesh"), file passes 12/12.
    - _Requirements: 1.4_

- [x] 3. Animator determinism and face
  - Evidence (reconciled 2026-11-25): code `src/engine/rig/animator.ts`, `src/engine/rig/face.ts`; test `src/engine/rig/animator.test.ts` ("keeps every pose channel finite and inside its documented range"), file passes 10/10; `src/engine/rig/face.test.ts` ("covers all 9 viseme ids and mirrors the voice engine openness table"), file passes 10/10.
  - Extend `src/engine/rig/animator.test.ts` and `face.test.ts`: identical input sequences give identical poses; every `EYE_STYLES` x `MOUTH_STYLES` combination valid; viseme shapes defined for all nine `VisemeId`
  - _Requirements: 2.2, 2.4, 2.5_

- [x] 4. Personality and voice-config properties
  - Evidence (reconciled 2026-11-25): code `shared/personalities.ts`; test `shared/personalities.test.ts` ("is robust to out-of-range and non-finite sliders"), file passes 47/47.
  - Extend `shared/personalities.test.ts`: all 12 presets x slider extremes (including NaN/out-of-range) give `VoiceConfig` with rate/pitch in 0.5..2; `applySliders(p, p.sliders)` is lossless; default mapping for the ten documented example products
  - _Requirements: 3.2, 3.3, 3.4, 3.7_

- [x] 4.1 Prompt lint matrix
  - Evidence (reconciled 2026-11-25): code `shared/personalityPrompts.ts`; test `shared/personalityPrompts.test.ts` ("lints clean for all 12 presets x 3 languages x {normal,cursed} x all modes"), file passes 26/26.
  - In `shared/personalityPrompts.test.ts` run `lintPersonalityPrompt` over `buildSystemPrompt` for every personality x language and assert `ok`
  - _Requirements: 5.1_

- [x] 5. Viseme timeline invariants
  - Evidence (reconciled 2026-11-25): code `src/engine/voice/visemes.ts`; test `src/engine/voice/visemes.test.ts` ("starts at 0, ordered, gap-free, positive segments, exact end, valid ids, monotone wordIndex"), file passes 24/24.
  - Extend `src/engine/voice/visemes.test.ts`: fast-check text (en/hinglish/hi, empty, long) -> timeline ordered, gap-free, non-negative, first viseme at 0, last ends within 50 ms of duration; empty audio safe
  - _Requirements: 4.2_

- [x] 5.1 Voice handle lifecycle
  - Evidence (reconciled 2026-11-25): code `src/engine/voice/handle.ts`; test `src/engine/voice/sync.test.ts` ("the mouth is shut whenever the audio is not playing: before start, while paused, after stop"), file passes 12/12; `src/engine/voice/engines.test.ts` ("silent handle has a real, valid timeline (the mouth still moves with captions)"), file passes 58/58. `handle.test.ts` was not created; the lifecycle is tested through the engine handles.
  - Add tests (e.g. `src/engine/voice/handle.test.ts`, create; absent on 2026-11-25) for `BaseVoiceHandle`: stop/pause/finish close the mouth; no sampling from an old timeline after replacement; `SyncQuality` reported
  - _Requirements: 4.3, 4.4_

- [x] 5.2 Audio alignment and cache key
  - Evidence (reconciled 2026-11-25): code `src/engine/voice/audioAlign.ts`, `src/engine/voice/kokoro.ts`; test `src/engine/voice/audioAlign.test.ts` ("total duration is exactly the PCM length incl. gaps; spans are ordered"), file passes 12/12; `src/engine/voice/engines.test.ts` ("caches identical requests (deterministic key) and uses a valid default voice"), file passes 58/58.
  - Add tests for `audioAlign.ts` (`splitIntoChunks`, `assembleChunks`, `buildChunkedTimeline` stays ordered and ends at total) and `kokoroCacheKey` (deterministic, differs on voice/speed/text)
  - _Requirements: 4.2, 4.8_

- [x] 6. Voice engine selection and fallbacks
  - Evidence (reconciled 2026-11-25): code `src/engine/voice/speak.ts`, `src/engine/voice/midnight.ts`; test `src/engine/voice/engines.test.ts` ("muted => silent only (no audio is ever generated)"), file passes 58/58.
  - Verify engine order Kokoro (opt-in) -> Web Speech -> silent with captions; Midnight chain reverts; mute respected
  - Files: `src/engine/voice/{kokoro,webspeech,silent,midnight}.ts`, `src/state/session.ts`
  - _Requirements: 4.1, 4.5, 4.6, 4.7_

- [ ] 7. Conversation wiring
  - Build the chat flow: prompt -> `spirit.speak` (`src/services/spirit.ts`, exists) -> `SpeakResponse` parse -> `checkText` -> voice; labelled `offlineSpeak` fallback; stop-speaking control; `bumpPossession('chat')`
  - Files: `src/rituals/possess/PossessPage.tsx`, `shared/guardrails/index.ts`, `shared/offline/speak.ts`, `src/state/possession.ts`
  - Tests: extend `shared/offline/offline.test.ts` (offline output always parses as `SpeakResponse` and passes `checkText`)
  - _Requirements: 5.1, 5.2, 5.3, 5.5, 5.6_
  - Partial (2026-11-25): done: `useConversation` in `src/rituals/possess/hooks.ts` calls `spirit.speak` and `bumpPossession('chat')`; `src/services/spirit.ts` parses and runs `guardSpeak` (wraps `checkText`) on live and offline output; offline label in `src/rituals/possess/Talk.tsx`; "Stop speaking" in `src/rituals/possess/Stage.tsx`; `shared/offline/offline.test.ts` ("speak") asserts the `SpeakResponse` parse, 60/60; missing: no test asserts that offline speak output passes `checkText` (no test references `guardSpeak` either).

- [x] 8. Possess page UI
  - Evidence (reconciled 2026-11-25): code `src/rituals/possess/PossessPage.tsx` (loading, empty, error states), `src/rituals/possess/PossessStudio.tsx` (desktop grid, mobile Tabs), `Deck.tsx`, `Panels.tsx` (restore preset, language, accessories), `Talk.tsx` (chat, mic PermissionState), `hooks.ts` (`upsertCreature` with error state); test `src/rituals/possess/logic.test.ts` ("restorePreset returns sliders + derived voice to the card (lossless)"), file passes 9/9. Layouts not checked in a browser in this job.
  - Personality cards (12, tilt, selected state announced), sliders with restore, language selector, accessory toggles, chat, states (loading/error/empty/permission-denied), desktop and mobile layouts
  - Reuse `src/components/ui/` and tokens; respect `useReducedMotion()`
  - Persist `Creature` via `src/services/db.ts`
  - _Requirements: 3.1, 3.5, 6.1, 6.2_

- [ ] 8.1 WebGL fallback
  - Static/2D fallback on context loss or no WebGL
  - _Requirements: 1.5, 6.3_
  - Partial (2026-11-25): done: no-WebGL static fallback (`hasWebGL()` in `src/components/creatures/useCreatureImage.ts`, flat image in `src/components/creatures/CreatureStage.tsx`, notice in `src/rituals/possess/Stage.tsx`); missing: no `webglcontextlost` handling found in `src/components/creatures` or `src/engine/creature`, and no test.

- [x]* 9. Cursed variants (stretch)
  - Evidence (reconciled 2026-11-25): code `src/rituals/possess/Deck.tsx`, `useCreatedCount` in `src/rituals/possess/hooks.ts`, `src/state/crypt.ts`; test `shared/personalities.test.ts` ("unlocks exactly at ten created creatures"), file passes 47/47; `src/state/crypt.test.ts` ("selectCursedUnlocked flips at CURSED_UNLOCK_COUNT"), file passes 12/12.
  - Persistent unlock after `CURSED_UNLOCK_COUNT` creatures; cursed eye/mouth/voice
  - _Requirements: 3.6_

- [ ] 10. Visual and audio verification
  - `node scripts/shot.mjs possess/<id> scratch/shots/possess.png` (+ `--mobile`, `--reduced-motion`); a lab route such as `lab/creature` and `lab/voice` for isolated checks
  - Record what was actually seen and heard; do not claim lip-sync quality beyond `SyncQuality`
  - _Requirements: 2, 4, 6_
  - Not done (2026-11-25): no dated screenshot or listening observation for `/possess/:id` is recorded in `docs/kirojournal.md` or `docs/_handoff/*.md`.

- [ ] 11. Run the checks
  - `npx vitest run src/engine/rig src/engine/voice shared/personalities.test.ts shared/personalityPrompts.test.ts shared/offline`, then `npm run typecheck`, `npm run lint`; report exact results
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/rig src/engine/voice shared/personalities.test.ts shared/personalityPrompts.test.ts shared/personalityBlend.test.ts src/rituals/possess src/state/possession.test.ts src/engine/interactions/scream.test.ts src/services/spirit.test.ts src/state/crypt.test.ts` passed 16 files, 319/319 tests; `shared/offline` passed 60/60 in the Summon run; typecheck and lint were not run in this job.
