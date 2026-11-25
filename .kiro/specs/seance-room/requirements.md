# Requirements Document - Seance Room

## Introduction

The Seance Room seats up to four creatures at one table and lets them talk to each other (argue, flirt, roast, agree, derail) with a human moderator who can interject, mute, remove, reorder and cue. Authority: `CLAUDE.md` 4.1, `docs/06_FEATURE_SPECIFICATIONS.md` section 9.2 (F37), `docs/07_AI_AND_VOICE_ARCHITECTURE.md`.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** `src/engine/seance/` is built and is pure TypeScript with injected dependencies: `types.ts` (limits, intents, transcript, config, reductions), `session.ts` (immutable session reducers), `turns.ts` (`decideNextTurn`, seeded and pure), `intents.ts` (`chooseIntent`, `buildSpeakRequest`), `moderation.ts` (`moderateUserText`, `playfulCheck`, `refusalLine`), `reactions.ts`, `runner.ts` (`runSeance` async generator), `controller.ts` (`SeanceController`), `text.ts`, `testkit.ts`, `index.ts`. Tests present: `intents`, `moderation`, `runner`, `turns` (`node node_modules/vitest/vitest.mjs run src/engine/seance` on 2026-11-25: 4 files, 71 tests passed); `session.test.ts` is absent. The Spirit side exists: `spirit.speak` and an offline spirit that recognises `SEANCE TABLE:` prompts (in-character chatter, not a real argument). API and the screen recipe are in `docs/_handoff/SEANCE.md`. `src/rituals/seance/SeancePage.tsx` is now a real page: `SeanceRoom`, `TableStage`/`MobileStage`, `ModeratorBar`, `Transcript`, `useSeanceTable` (wires `spirit.speak`, labels line sources, calls `bumpPossession('seance')`), and `conductor.ts` (one voiced line at a time, captions when no voice), with `conductor.test.ts` and `pure.test.ts`. Still missing: `session.test.ts` and a finite/non-negative weights property for `intentWeights`. No screenshot or listening check of `/seance` is recorded, so the visual, audio and mobile behaviour has not been verified in a browser in this repo's records.

## Requirements

### Requirement 1: Table and seating

**User Story:** As a user, I want to seat up to four of my creatures, so that I can watch them interact.

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL seat at most `MAX_SEANCE_CREATURES` (4) creatures; WHEN a fifth is added THE SYSTEM SHALL reject with reason `full` and a user-facing message.
2. IF the same creature is added twice THEN THE SYSTEM SHALL reject with `duplicate`.
3. WHEN the user removes or reorders creatures THE SYSTEM SHALL update the session, invalidate any in-flight line (`epoch`), and keep the transcript intact.
4. THE SYSTEM SHALL require at least `MIN_ACTIVE_SPEAKERS` (2) unmuted creatures to converse and SHALL show why when conversation cannot start (`cannot-start`).
5. THE SYSTEM SHALL build seats from existing creatures and products (`toSeanceCreature`) without mutating them.

**Verification:** `src/engine/seance/runner.test.ts`, `turns.test.ts` (extend seat/limit cases; session reducer tests to add if absent).

### Requirement 2: Turn management

**User Story:** As a viewer, I want orderly, fair conversation, so that creatures do not talk over each other.

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL never allow simultaneous speech: the runner SHALL commit one line at a time and SHALL NOT start the next line until the consumer has pulled past `turn-end`.
2. THE SYSTEM SHALL ensure no creature speaks a third time in a row (user lines do not reset the streak).
3. THE SYSTEM SHALL ensure every unmuted creature speaks within any window of 2N creature turns, where N is the number of unmuted creatures (starvation rule).
4. WHEN the moderator addresses a creature by name or cues "you're up" THE SYSTEM SHALL make that creature speak next, subject to the streak rule.
5. WHERE `orderMode` is `round-robin` THE SYSTEM SHALL follow the seating order; WHERE `dynamic` THE SYSTEM SHALL choose by personality-weighted propensity.
6. THE SYSTEM SHALL be deterministic: the same seed and the same inputs produce the same decisions and conversation (`decideNextTurn` is a pure function of the session).
7. WHERE interruptions are enabled and a creature's drama is high THE SYSTEM SHALL allow a cut-in with a recorded `cutAt`, and the interrupted line's visible text SHALL end at `cutAt`.
8. THE SYSTEM SHALL cap creature turns per round (`maxTurnsPerRound`) and per session (`maxTotalTurns`) and Spirit calls per minute (`maxSpeaksPerMinute`).

**Verification:** `turns.test.ts` (properties: streak <= 2, starvation bound, determinism, cue/address priority).

### Requirement 3: Intents and personality

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL choose an intent (`argue`, `flirt`, `roast`, `agree`, `derail`) from personality propensity scaled by sliders and pair boosts, damped against repetition, and sampled with the seeded RNG.
2. WHERE mode is `roast` THE SYSTEM SHALL make roasts dominate and flirting/agreement rare.
3. THE SYSTEM SHALL generate each line through the Spirit Router `/speak` with the intent encoded in the request, with the speaker's own personality, language and product facts, and SHALL NOT let a creature state unsupported product claims.

### Requirement 4: Moderation and safety

**Priority:** P1

#### Acceptance Criteria

1. WHEN the moderator submits a topic or interjection THE SYSTEM SHALL sanitise it (prompt-injection neutralisation, PII stripping, length caps `MAX_TOPIC_CHARS` / `MAX_INTERJECTION_CHARS`) and reject unplayful content (threats, self-harm incitement, group-targeted hate, sexual content, roasting real people) with a clear message.
2. WHEN a creature line violates the playful filter or brand guardrails THE SYSTEM SHALL replace it with an in-character refusal (`refusalLine`) or rewrite it via `checkText` (mode `reply`) and record the action in `moderation` state; it SHALL NOT silently drop the line.
3. THE SYSTEM SHALL tag every line with its `source` (`live`, `cache`, `offline`, `fallback`, `refusal`, `user`) so offline or fallback lines are never presented as live AI.
4. THE SYSTEM SHALL document the moderation limits: regex-based first line of defence, not a toxicity classifier.

**Verification:** `moderation.test.ts` (extend with fast-check: output of `checkText`-processed lines re-passes; refusals exist for all 12 personalities x 3 languages).

### Requirement 5: Controls and cancellation

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL provide start, pause, resume, mute, remove, reorder, cue and end controls, each taking effect immediately.
2. WHEN the moderator ends, pauses, or navigates away THE SYSTEM SHALL abort the in-flight Spirit call (raced against the abort signal) and stop audio and animation immediately.
3. IF three consecutive Spirit errors occur THEN THE SYSTEM SHALL end the round with an error event rather than loop.
4. WHEN the moderator interjects during generation THE SYSTEM SHALL discard any prefetched line (`line-discarded`) and answer the moderator next.

### Requirement 6: Reactions, voice and screen

**Priority:** P1

#### Acceptance Criteria

1. WHEN a line appears THE SYSTEM SHALL emit up to `maxReactionsPerLine` non-verbal reactions (emoji-free label, `Emotion`, delay) from other seated creatures, including muted ones.
2. WHERE sound is enabled and not muted THE SYSTEM SHALL play each line in the speaker's voice (one at a time), with captions, and SHALL show animated speech bubbles with accessible text.
3. WHILE `useReducedMotion()` is true THE SYSTEM SHALL replace bubble pop and creature motion with static emphasis.
4. THE SYSTEM SHALL provide loading, error, empty (no creatures seated), disabled, and mobile layouts, and SHALL bump the Possession Meter (`bumpPossession('seance')`) when a Seance starts.

## Open questions

- Whether the Seance works offline-only for the demo, and how `source: 'offline'` lines are labelled in the UI.
- Whether group voice playback needs a shared audio queue with the Possess voice engine.
