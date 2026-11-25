# Implementation Plan - Seance Room

All checkboxes are intentionally unchecked. The Seance engine and its tests exist from the overnight Claude Code build; tasks cover verification, missing properties, the page and voice playback. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Verify file existence against the tree first.

## Code status (Claude Code audit, 2026-11-25)

Status column = what a Claude Code audit of the tree found on 2026-11-25. It is NOT Kiro evidence and no box below is ticked: tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`.

| Task | Status in the tree |
|---|---|
| 1 | Audit redone by Claude Code; Kiro still to run it as a spec task |
| 2, 4, 5, 6 | `turns`, `runner`, `moderation`, `intents` tests exist (fast-check properties for no-3-in-a-row, 2N fairness, determinism, cancellation); extend per the sub-tasks |
| 3 | Gap: no `session.test.ts` |
| 7 | Client exists (`spirit.speak`); page wiring is a gap |
| 8, 8.1, 9 | Gap: `SeancePage.tsx` is a placeholder; `CreatureStage`, `speakAs` and the SEANCE handoff recipe exist |
| 10 | Not re-run by this audit |

- [ ] 1. Baseline audit
  - Read `src/engine/seance/*.ts` and the four test files; map every acceptance criterion to code or a gap
  - _Requirements: 1-6_

- [ ] 2. Turn-manager properties
  - Extend `src/engine/seance/turns.test.ts`: fast-check random seats (2-4), sliders, seeds, histories -> no third consecutive turn, starvation bound 2N, determinism, cue/address priority, muted never chosen, round-robin follows seating
  - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6_

- [ ] 3. Seating and session reducers
  - Add `src/engine/seance/session.test.ts` (create; absent on 2026-11-25): 5th creature rejected with `full`, duplicate rejected, remove/reorder bump `epoch` and keep transcript, `canConverse` needs two unmuted, `toSeanceCreature` does not mutate its inputs (deep-freeze)
  - _Requirements: 1.1-1.5_

- [ ] 4. Runner behaviour
  - Extend `src/engine/seance/runner.test.ts` using `testkit.ts`: event order per turn, abort stops promptly, interjection discards prefetch, three consecutive errors end the round, rate limit `maxSpeaksPerMinute` respected, `maxTotalTurns` ends the session, `source` tags correct
  - _Requirements: 2.1, 2.8, 5.2, 5.3, 5.4, 4.3_

- [ ] 5. Moderation matrix
  - Extend `src/engine/seance/moderation.test.ts`: every `REFUSALS[personality][language]` is non-empty and passes `checkText`; injected instructions in topic/interjection never survive `moderateUserText`; length caps hold; PII stripped
  - _Requirements: 4.1, 4.2_

- [ ] 6. Intents
  - Extend `src/engine/seance/intents.test.ts`: roast mode skews to roast, weights always finite and non-negative for slider extremes, `buildSpeakRequest` parses against `SpeakRequest`
  - _Requirements: 3.1, 3.2, 3.3_

- [ ] 7. Spirit client wiring
  - Provide `deps.speak` through the typed client in `src/services/` (see spirit-router task 10); surface `mode` so offline lines are labelled
  - Files: `src/rituals/seance/SeancePage.tsx`, `src/services/spirit.ts` (exists)
  - _Requirements: 3.3, 4.3_

- [ ] 8. Seance page UI
  - Table with up to four creatures, topic input, moderator controls (start/pause/resume/mute/remove/reorder/cue/end), animated speech bubbles with accessible text, reaction pops, states (empty, loading, error, disabled), desktop and mobile layouts
  - Reuse `src/components/ui/` and tokens; reduced-motion variant; `bumpPossession('seance')`
  - _Requirements: 5.1, 6.1, 6.3, 6.4_

- [ ] 8.1 Voice playback queue
  - Play one line at a time through the Possess voice engine; await playback before pulling past `turn-end`; muted creatures skip audio only; captions always
  - Files: `src/engine/voice/*` (read-only use), `src/rituals/seance/SeancePage.tsx`
  - _Requirements: 2.1, 6.2_

- [ ] 9. Visual and audio verification
  - `node scripts/shot.mjs seance scratch/shots/seance.png` (+ `--mobile`, `--reduced-motion`); record what was seen and heard
  - _Requirements: 6_

- [ ] 10. Run the checks
  - `npx vitest run src/engine/seance`, then `npm run typecheck`, `npm run lint`; report exact results
