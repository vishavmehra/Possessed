# Implementation Plan - Seance Room

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/11 ticked. After: 6/11 ticked.

- [ ] 1. Baseline audit
  - Read `src/engine/seance/*.ts` and the four test files; map every acceptance criterion to code or a gap
  - _Requirements: 1-6_
  - Not done (2026-11-25): no saved criteria-to-code audit document exists; the per-task notes in this file are the current gap list.

- [x] 2. Turn-manager properties
  - Evidence (reconciled 2026-11-25): code `src/engine/seance/turns.ts`; test `src/engine/seance/turns.test.ts` ("nobody speaks 3 times in a row, even with random moderator interjections"), file passes 15/15.
  - Extend `src/engine/seance/turns.test.ts`: fast-check random seats (2-4), sliders, seeds, histories -> no third consecutive turn, starvation bound 2N, determinism, cue/address priority, muted never chosen, round-robin follows seating
  - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6_

- [ ] 3. Seating and session reducers
  - Add `src/engine/seance/session.test.ts` (create; absent on 2026-11-25): 5th creature rejected with `full`, duplicate rejected, remove/reorder bump `epoch` and keep transcript, `canConverse` needs two unmuted, `toSeanceCreature` does not mutate its inputs (deep-freeze)
  - _Requirements: 1.1-1.5_
  - Partial (2026-11-25): done: `src/engine/seance/session.ts`; `src/engine/seance/turns.test.ts` covers "refuses a fifth creature (create + add)", "rejects duplicate ids and bad reorders" and "needs two unmuted creatures" (15/15); missing: `src/engine/seance/session.test.ts` does not exist, and no test checks the `epoch` bump with an intact transcript or that `toSeanceCreature` leaves deep-frozen inputs untouched.

- [x] 4. Runner behaviour
  - Evidence (reconciled 2026-11-25): code `src/engine/seance/runner.ts`; test `src/engine/seance/runner.test.ts` ("falls back on a throwing Spirit, and three in a row end the round"), file passes 26/26.
  - Extend `src/engine/seance/runner.test.ts` using `testkit.ts`: event order per turn, abort stops promptly, interjection discards prefetch, three consecutive errors end the round, rate limit `maxSpeaksPerMinute` respected, `maxTotalTurns` ends the session, `source` tags correct
  - _Requirements: 2.1, 2.8, 5.2, 5.3, 5.4, 4.3_

- [x] 5. Moderation matrix
  - Evidence (reconciled 2026-11-25): code `src/engine/seance/moderation.ts`; test `src/engine/seance/moderation.test.ts` ("exist for every personality x language, are in the right script, and pass the real guardrails"), file passes 21/21.
  - Extend `src/engine/seance/moderation.test.ts`: every `REFUSALS[personality][language]` is non-empty and passes `checkText`; injected instructions in topic/interjection never survive `moderateUserText`; length caps hold; PII stripped
  - _Requirements: 4.1, 4.2_

- [ ] 6. Intents
  - Extend `src/engine/seance/intents.test.ts`: roast mode skews to roast, weights always finite and non-negative for slider extremes, `buildSpeakRequest` parses against `SpeakRequest`
  - _Requirements: 3.1, 3.2, 3.3_
  - Partial (2026-11-25): done: `src/engine/seance/intents.ts`; `src/engine/seance/intents.test.ts` (9/9) covers roast mode ("sass sliders and roast mode shift the mix; being roasted invites a roast back") and `SpeakRequest` parsing ("encodes the intent, quotes the line being answered, and always satisfies the SpeakRequest schema"); missing: no test asserts `intentWeights` are finite and non-negative at slider extremes.

- [x] 7. Spirit client wiring
  - Evidence (reconciled 2026-11-25): code `src/rituals/seance/useSeanceTable.ts` (`speak: (req, o) => spirit.speak(req, o)`), `src/rituals/seance/copy.ts` (`sourceLabel`); test `src/rituals/seance/pure.test.ts` ("labels every source honestly (AC10)"), file passes 19/19.
  - Provide `deps.speak` through the typed client in `src/services/` (see spirit-router task 10); surface `mode` so offline lines are labelled
  - Files: `src/rituals/seance/SeancePage.tsx`, `src/services/spirit.ts` (exists)
  - _Requirements: 3.3, 4.3_

- [x] 8. Seance page UI
  - Evidence (reconciled 2026-11-25): code `src/rituals/seance/SeancePage.tsx`, `src/rituals/seance/SeanceRoom.tsx`, `src/rituals/seance/ModeratorBar.tsx`, `src/rituals/seance/useSeanceTable.ts` (`bumpPossession('seance')`); test `src/rituals/seance/pure.test.ts` ("explains why Begin is disabled"), file passes 19/19.
  - Table with up to four creatures, topic input, moderator controls (start/pause/resume/mute/remove/reorder/cue/end), animated speech bubbles with accessible text, reaction pops, states (empty, loading, error, disabled), desktop and mobile layouts
  - Reuse `src/components/ui/` and tokens; reduced-motion variant; `bumpPossession('seance')`
  - _Requirements: 5.1, 6.1, 6.3, 6.4_

- [x] 8.1 Voice playback queue
  - Evidence (reconciled 2026-11-25): code `src/rituals/seance/conductor.ts`; test `src/rituals/seance/conductor.test.ts` ("speaks one line at a time and creates line N+1 only after line N settled"), file passes 6/6.
  - Play one line at a time through the Possess voice engine; await playback before pulling past `turn-end`; muted creatures skip audio only; captions always
  - Files: `src/engine/voice/*` (read-only use), `src/rituals/seance/SeancePage.tsx`
  - _Requirements: 2.1, 6.2_

- [ ] 9. Visual and audio verification
  - `node scripts/shot.mjs seance scratch/shots/seance.png` (+ `--mobile`, `--reduced-motion`); record what was seen and heard
  - _Requirements: 6_
  - Not done (2026-11-25): no dated screenshot or listening observations of `/seance` are recorded in `docs/kirojournal.md` or `docs/_handoff/`.

- [ ] 10. Run the checks
  - `npx vitest run src/engine/seance`, then `npm run typecheck`, `npm run lint`; report exact results
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run src/engine/seance` passed 4/4 files, 71/71 tests. typecheck and lint not run in this job.
