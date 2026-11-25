# Requirements Document - Haunted Arena

## Introduction

The Haunted Arena is a multiplayer roast battle: two creatures, a room code and QR, phones that vote, live tally updates on the host screen, creature mood reacting to the vote, and a winner announcement. Authority: `CLAUDE.md` 4.5, `docs/06_FEATURE_SPECIFICATIONS.md` section 10.1 (F40), `docs/18_TESTING_AND_QA_STRATEGY.md` 11.2.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** built: `shared/arena/` (`tally.ts` vote accounting, `room.ts` pure room state machine, `protocol.ts` Zod wire protocol and constants, `throttle.ts` 5 Hz tally throttle and per-peer token bucket, `engine.ts` transport-agnostic `RoomEngine`), `worker/src/arena/` (`ArenaRoom.ts` SQLite-backed Durable Object, `cf.ts` structural types, `router.ts`, `index.ts`), the Worker wiring (`ARENA_ROOM` binding and `arena-v1` migration in `worker/wrangler.toml`, `/arena*` routed from `worker/src/index.ts`), the in-browser host and links (`src/engine/arena/{localHost,links,deviceId,mood}.ts`), and the pages and parts in `src/rituals/arena/` (`ArenaPage`, `ArenaVotePage`, `ArenaStage`, `ArenaTicket`, `VoteBar`, `ContestantPicker`, `useArenaHost`, `useArenaVoter`, `arenaApi`, `arenaState`). Tests present: `shared/arena/{engine,protocol,room,tally,security}.test.ts`, `shared/arena/throttle.coverage.test.ts` (token bucket; the 5 Hz throttle property is in `room.test.ts`), `worker/src/arena/arena.test.ts` (Durable Object through fake sockets, alarms, hibernation, router), `src/engine/arena/mood.test.ts`, `src/engine/arena/localHost.test.ts` (dispose and timers only, no fake BroadcastChannel pair), `src/rituals/arena/arena.test.ts`, plus the `/arena wiring` suite in `worker/src/index.test.ts`. Gaps: `bumpPossession('arena')` is not called by the arena pages, and the hand-written roast lines in `mood.ts` are not run through `checkText` in a test. Handoff: `docs/_handoff/ARENA.md`. The real WebSocket upgrade (`WebSocketPair`) has NEVER run: the Durable Object is tested only through fake runtimes, and nothing has been tried against `wrangler dev`, a deployed Worker or real phones. `vite.config.ts` now has `ws: true` on the `/api` proxy, but cloud mode through the dev server has not been tried. No `wrangler dev` or two-device run is recorded.

Priority: Tier 1 upgrade (P1). Do not start before the core rituals are stable (`docs/14` scope rule).

## Requirements

### Requirement 1: Room creation and joining

**User Story:** As a host, I want a room code and QR, so that friends can join from their phones without installing anything.

**Priority:** P1

#### Acceptance Criteria

1. WHEN the host creates an arena with two distinct contestants THE SYSTEM SHALL return a room code from `ROOM_CODE_ALPHABET` (4-6 characters, default 5, no ambiguous characters) and a secret host token, and render a scannable QR code to the voter URL.
2. IF the code is already taken THEN THE SYSTEM SHALL reject creation (HTTP 409) and the client SHALL retry with a new code.
3. WHEN a phone opens the voter URL THE SYSTEM SHALL show the two contestants and join the room as a voter; WHEN the code is unknown or expired THE SYSTEM SHALL show a clear not-found state.
4. IF the cloud arena is unavailable (non-201 from `/arena/new`, WebSocket failure) THEN THE SYSTEM SHALL fall back to the in-browser local host (BroadcastChannel) and label it as local mode.
5. THE SYSTEM SHALL cap sockets per room (`MAX_SOCKETS_PER_ROOM`) and expire idle rooms after `ARENA_ROOM_TTL_MS`.

**Verification:** `shared/arena/protocol.test.ts` (room code properties), `room.test.ts`, `engine.test.ts`, `worker/src/arena/arena.test.ts` (router and Durable Object with fakes).

### Requirement 2: Rounds

**Priority:** P1

#### Acceptance Criteria

1. WHEN the host starts a round THE SYSTEM SHALL open exactly one round with a duration between `ARENA_MIN_ROUND_MS` and `ARENA_MAX_ROUND_MS` (default `ARENA_DEFAULT_ROUND_MS`), closing any previously open round first.
2. WHEN the round timer elapses or the host ends the round THE SYSTEM SHALL close it and compute the round result (winner or tie) from accepted votes only; the closing SHALL happen server-side (Durable Object alarm), not by a client clock.
3. THE SYSTEM SHALL allow at most `ARENA_MAX_ROUNDS` rounds per room and report `too_many_rounds` beyond that.
4. WHEN all rounds are finished THE SYSTEM SHALL compute the match result (wins and votes per side, winner or tie).
5. THE SYSTEM SHALL only allow the host (verified by hashed host token) to start and end rounds; a voter attempting it SHALL receive `not_host`.

### Requirement 3: Voting

**Priority:** P1

#### Acceptance Criteria

1. WHEN a phone sends a vote while a round is open THE SYSTEM SHALL accept the first vote per device per round and reject later ones as `duplicate`; a changed mind is a duplicate, not a re-vote.
2. THE SYSTEM SHALL reject votes with `no_open_round`, `round_closed`, `unknown_contestant`, `invalid_device` or `capacity` and SHALL return an `ack` with the reason.
3. THE SYSTEM SHALL store device ids only as a salted hash and SHALL NOT expose a device id or hash in any server message.
4. THE SYSTEM SHALL maintain the invariant that the tally equals the number of accepted votes (derived from the per-device map), that a disconnect adds no vote, and that state is consistent across clients.
5. THE SYSTEM SHALL cap votes per round (`ARENA_MAX_VOTES_PER_ROUND`) and rate-limit each peer with a token bucket.
6. THE SYSTEM SHALL document that "one vote per phone" is enforced per client-generated device token, not per human; clearing storage creates a new device.

**Verification:** `tally.test.ts`, `room.test.ts`, `engine.test.ts` (extend model-based fast-check: tally = accepted votes under any message interleaving).

### Requirement 4: Live updates

**Priority:** P1

#### Acceptance Criteria

1. WHILE a round is open THE SYSTEM SHALL broadcast tally messages to all identified peers at most `ARENA_TALLY_HZ` (5) per second with strictly increasing `seq`, and SHALL send an unthrottled tally when a round starts or ends.
2. THE SYSTEM SHALL give clients a server clock offset (`serverNow`) so countdowns match across devices.
3. IF a WebSocket closes THEN THE SYSTEM SHALL let the client reconnect and receive a `welcome` with the current room view and its `yourSide` if it already voted.
4. THE SYSTEM SHALL validate every incoming message against `ClientMsg` (size limit `ARENA_MAX_CLIENT_MSG_CHARS`) and answer malformed ones with `bad_message`/`too_large` without crashing the room.

**Verification:** `shared/arena/throttle.ts` has no dedicated test file when this spec was written (add one), `engine.test.ts` for throttling behaviour.

### Requirement 5: Creature mood and winner announcement

**Priority:** P1

#### Acceptance Criteria

1. WHILE a round is open THE SYSTEM SHALL map the live vote share to each creature's mood (e.g. smug when leading, panicked when trailing, furious when badly behind) using the `Emotion` set; the mapping is the pure function `moodsFor` in `src/engine/arena/mood.ts` (thresholds `CLOSE_BAND`, `LEAD`, `ROUT`; tests in `mood.test.ts`) and SHALL never change the tally.
2. WHEN a round or the match ends THE SYSTEM SHALL announce the winner (or tie) with a visible and screen-reader-accessible result; `useReducedMotion()` SHALL replace celebratory motion with static emphasis.
3. WHEN an arena round starts THE SYSTEM SHALL bump the Possession Meter (`bumpPossession('arena')`).
4. Roast content SHALL pass the same guardrails and playful filters as the Seance (no real people, no threats, no group-targeted hate, no unsupported claims).

### Requirement 6: Screens

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL provide a host screen (`ArenaPage`) with contestants, QR, room code, round controls, live bars and winner state, and a voter screen (`ArenaVotePage`) optimised for phones with large tap targets, vote confirmation and a clear "already voted" state.
2. THE SYSTEM SHALL provide loading, waiting, active, finished, error, not-found, disconnected and reconnecting states, keyboard operability, and accessible live regions for tally changes (rate-limited announcements).

## Open questions

- Round length and the one-vote identity mechanism beyond the device token (docs/06 says "participant", CLAUDE.md says "phone").
- Whether local (BroadcastChannel) mode is acceptable for the judged demo if the Durable Object is not deployed.
- Free-plan Durable Object (SQLite-backed) limits must be verified before deployment.
