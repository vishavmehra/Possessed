# Implementation Plan - Possess

All checkboxes are intentionally unchecked. Much of the engine exists from the overnight Claude Code build; these tasks cover verification, missing tests, integration and the page. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Verify file existence against the tree before starting.

## Code status (Claude Code audit, 2026-11-25)

Status column = what a Claude Code audit of the tree found on 2026-11-25. It is NOT Kiro evidence and no box below is ticked: tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`.

| Task | Status in the tree |
|---|---|
| 1 | Audit redone by Claude Code; Kiro still to run it as a spec task |
| 2, 3 | `mesh.test.ts`, `animator.test.ts`, `face.test.ts` exist; extend per the sub-tasks |
| 4, 4.1 | `personalities.test.ts`, `personalityPrompts.test.ts`, `personalityBlend.test.ts` exist; confirm the matrix is complete |
| 5 | `visemes.test.ts` exists |
| 5.1 | Gap: no `handle.test.ts`; handle lifecycle is only covered indirectly (`engines.test.ts` playback suites, `sync.test.ts`) |
| 5.2 | `audioAlign.test.ts` and `kokoroCacheKey` cases exist; confirm against the sub-task list |
| 6 | `engines.test.ts` covers the fallback chain, Midnight and speech input |
| 7 | Engine side done (`spirit.speak`, `offlineSpeak`, `checkText`); page wiring is a gap |
| 8, 8.1, 9, 10 | Gap: `PossessPage.tsx` is a placeholder; cards, `CreatureStage`, `/lab/creature` and `/lab/voice` exist as building blocks; cursed data exists in the presets, unlock UI does not |
| 11 | Not re-run by this audit |

- [ ] 1. Baseline audit
  - Map each acceptance criterion to `shared/personalities.ts`, `shared/personalityPrompts.ts`, `src/engine/rig/*`, `src/engine/voice/*`; list gaps; do not rewrite working code
  - _Requirements: 1-6_

- [ ] 2. Rig mesh invariants
  - [ ] 2.1 Extend `src/engine/rig/mesh.test.ts`: fast-check random `DeformParams` within `DEFORM_RANGES` -> no flipped triangles, area within `AREA_TOLERANCE`, finite vertices; reset equals rest
    - _Requirements: 1.2, 1.3_
  - [ ] 2.2 Degenerate input test: empty/null alpha mask -> valid fallback mesh (`buildRigMesh(null, aspect)`)
    - _Requirements: 1.4_

- [ ] 3. Animator determinism and face
  - Extend `src/engine/rig/animator.test.ts` and `face.test.ts`: identical input sequences give identical poses; every `EYE_STYLES` x `MOUTH_STYLES` combination valid; viseme shapes defined for all nine `VisemeId`
  - _Requirements: 2.2, 2.4, 2.5_

- [ ] 4. Personality and voice-config properties
  - Extend `shared/personalities.test.ts`: all 12 presets x slider extremes (including NaN/out-of-range) give `VoiceConfig` with rate/pitch in 0.5..2; `applySliders(p, p.sliders)` is lossless; default mapping for the ten documented example products
  - _Requirements: 3.2, 3.3, 3.4, 3.7_

- [ ] 4.1 Prompt lint matrix
  - In `shared/personalityPrompts.test.ts` run `lintPersonalityPrompt` over `buildSystemPrompt` for every personality x language and assert `ok`
  - _Requirements: 5.1_

- [ ] 5. Viseme timeline invariants
  - Extend `src/engine/voice/visemes.test.ts`: fast-check text (en/hinglish/hi, empty, long) -> timeline ordered, gap-free, non-negative, first viseme at 0, last ends within 50 ms of duration; empty audio safe
  - _Requirements: 4.2_

- [ ] 5.1 Voice handle lifecycle
  - Add tests (e.g. `src/engine/voice/handle.test.ts`, create; absent on 2026-11-25) for `BaseVoiceHandle`: stop/pause/finish close the mouth; no sampling from an old timeline after replacement; `SyncQuality` reported
  - _Requirements: 4.3, 4.4_

- [ ] 5.2 Audio alignment and cache key
  - Add tests for `audioAlign.ts` (`splitIntoChunks`, `assembleChunks`, `buildChunkedTimeline` stays ordered and ends at total) and `kokoroCacheKey` (deterministic, differs on voice/speed/text)
  - _Requirements: 4.2, 4.8_

- [ ] 6. Voice engine selection and fallbacks
  - Verify engine order Kokoro (opt-in) -> Web Speech -> silent with captions; Midnight chain reverts; mute respected
  - Files: `src/engine/voice/{kokoro,webspeech,silent,midnight}.ts`, `src/state/session.ts`
  - _Requirements: 4.1, 4.5, 4.6, 4.7_

- [ ] 7. Conversation wiring
  - Build the chat flow: prompt -> `spirit.speak` (`src/services/spirit.ts`, exists) -> `SpeakResponse` parse -> `checkText` -> voice; labelled `offlineSpeak` fallback; stop-speaking control; `bumpPossession('chat')`
  - Files: `src/rituals/possess/PossessPage.tsx`, `shared/guardrails/index.ts`, `shared/offline/speak.ts`, `src/state/possession.ts`
  - Tests: extend `shared/offline/offline.test.ts` (offline output always parses as `SpeakResponse` and passes `checkText`)
  - _Requirements: 5.1, 5.2, 5.3, 5.5, 5.6_

- [ ] 8. Possess page UI
  - Personality cards (12, tilt, selected state announced), sliders with restore, language selector, accessory toggles, chat, states (loading/error/empty/permission-denied), desktop and mobile layouts
  - Reuse `src/components/ui/` and tokens; respect `useReducedMotion()`
  - Persist `Creature` via `src/services/db.ts`
  - _Requirements: 3.1, 3.5, 6.1, 6.2_

- [ ] 8.1 WebGL fallback
  - Static/2D fallback on context loss or no WebGL
  - _Requirements: 1.5, 6.3_

- [ ]* 9. Cursed variants (stretch)
  - Persistent unlock after `CURSED_UNLOCK_COUNT` creatures; cursed eye/mouth/voice
  - _Requirements: 3.6_

- [ ] 10. Visual and audio verification
  - `node scripts/shot.mjs possess/<id> scratch/shots/possess.png` (+ `--mobile`, `--reduced-motion`); a lab route such as `lab/creature` and `lab/voice` for isolated checks
  - Record what was actually seen and heard; do not claim lip-sync quality beyond `SyncQuality`
  - _Requirements: 2, 4, 6_

- [ ] 11. Run the checks
  - `npx vitest run src/engine/rig src/engine/voice shared/personalities.test.ts shared/personalityPrompts.test.ts shared/offline`, then `npm run typecheck`, `npm run lint`; report exact results
