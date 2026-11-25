# Implementation Plan - Haunted Arena

Reconciled 2026-11-25 in a Kiro IDE session: each box was checked against the tree and the cited test file was run with `node node_modules/vitest/vitest.mjs run <file>`. A tick means the code and a passing test exist; most of this code was written by Claude Code agents before this reconciliation, so a tick is not a claim that Kiro wrote it. typecheck and lint were not run in this job. Before: 0/13 ticked. After: 6/13 ticked.

Stretch tier: do not start while a core ritual spec has open P0 tasks.

- [ ] 1. Baseline audit
  - Read `shared/arena/*`, `worker/src/arena/*`, `src/rituals/arena/*`; map criteria to code; list what is missing (local host, mood, wiring, pages)
  - _Requirements: 1-6_
  - Not done (2026-11-25): no saved criteria-to-code audit document exists; the per-task notes in this file are the current gap list.

- [ ] 2. Model-based vote invariants
  - Extend `shared/arena/engine.test.ts` and `tally.test.ts`: fast-check random sequences of hello/vote/round.start/round.end from many peers -> tally equals accepted votes, <= 1 open round, first vote per device wins, rejections carry a `VoteReason`, no `ServerMsg` contains a device id or hash
  - _Requirements: 3.1-3.4_
  - Partial (2026-11-25): done: model-checked property in `shared/arena/engine.test.ts` ("tally == accepted votes, disconnects add nothing, and the winner announced at the end equals the model winner"), 21/21, plus the tally property in `shared/arena/tally.test.ts` 9/9; missing: the property does not assert that every rejection carries a `VoteReason` or that no `ServerMsg` contains a device id or hash (both are covered only by example tests, e.g. `shared/arena/room.test.ts` "raw device ids never appear in state or views").

- [x] 3. Throttle and bucket
  - Evidence (reconciled 2026-11-25): code `shared/arena/throttle.ts`; test `shared/arena/throttle.coverage.test.ts` ("property: tokens stay within [0, capacity] and allowed count never exceeds capacity + refill"), file passes 9/9; test `shared/arena/room.test.ts` ("PROPERTY: sends are >= 200 ms apart (<= 5 per second), every change is eventually covered, never more sends than changes"), file passes 26/26. The test file is named `throttle.coverage.test.ts`, not `throttle.test.ts`.
  - Create `shared/arena/throttle.test.ts` (absent on 2026-11-25; `engine.test.ts` has a 5 Hz suite): `planTally` never schedules more than `ARENA_TALLY_HZ` per second and always eventually flushes pending changes; `takeToken` never negative, refills at `BUCKET_REFILL_PER_SEC`, warns once per window
  - _Requirements: 4.1, 3.5_

- [x] 4. Protocol and room codes
  - Evidence (reconciled 2026-11-25): code `shared/arena/protocol.ts`; test `shared/arena/protocol.test.ts` ("generates 4-6 char codes from the alphabet, for any random source"), file passes 14/14.
  - Extend `shared/arena/protocol.test.ts`: `generateRoomCode` always matches `RoomCode`, `normalizeRoomCode` is idempotent and rejects ambiguous characters, oversize and malformed messages rejected without throwing
  - _Requirements: 1.1, 4.4_

- [x] 5. Room lifecycle
  - Evidence (reconciled 2026-11-25): code `shared/arena/room.ts`; test `shared/arena/room.test.ts` ("supports consecutive rounds, up to the cap"), file passes 26/26.
  - Extend `shared/arena/room.test.ts`: rounds capped at `ARENA_MAX_ROUNDS`, round closes at `nextAlarm`, host-only start/end, expired idle room, `viewOf` matches state
  - _Requirements: 2, 1.5_

- [x] 6. Worker wiring
  - Evidence (reconciled 2026-11-25): code `worker/wrangler.toml` (`ARENA_ROOM` binding, `arena-v1` migration), `worker/src/index.ts` (`/arena*` -> `handleArena`, `export { ArenaRoom }`); test `worker/src/index.test.ts` ("routes /arena/new and /arena/:code through the Durable Object namespace, behind the origin check"), file passes 80/80.
  - Add the Durable Object binding and `arena-v1` migration to `worker/wrangler.toml`; export `ArenaRoom` and route `/arena*` to `handleArena` in `worker/src/index.ts`
  - Files: `worker/wrangler.toml`, `worker/src/index.ts`, `worker/src/arena/*` (coordinate with the spirit-router spec owner; do not break existing routes)
  - _Requirements: 1.1, 1.2_

- [x] 6.1 Worker tests with fakes
  - Evidence (reconciled 2026-11-25): code `worker/src/arena/ArenaRoom.ts`, `worker/src/arena/router.ts`; test `worker/src/arena/arena.test.ts` ("host + phones: one vote per phone, tally == accepted votes, the alarm closes the round and announces the right winner"), file passes 25/25.
  - Extend `worker/src/arena/arena.test.ts` (exists; router, Durable Object routes, a full round over fake sockets, hibernation, alarms) using the structural types in `cf.ts`: create (201), duplicate code (409), view (200/404), WS hello/vote/ack flow, alarm closes a round, bad host token rejected
  - _Requirements: 1.1, 1.2, 2.2, 2.5_

- [ ] 7. Local (in-browser) host
  - `src/engine/arena/localHost.ts` exists: a BroadcastChannel transport around `RoomEngine`, same protocol, labelled "local mode"
  - Create the missing test with a fake channel pair in `src/engine/arena/localHost.test.ts`
  - _Requirements: 1.4_
  - Partial (2026-11-25): done: `src/engine/arena/localHost.ts`, "Local mode" labels in `src/rituals/arena/ArenaPage.tsx` and `ArenaTicket.tsx`, and `src/engine/arena/localHost.test.ts` 3/3 (dispose clears timers); missing: no test drives host and voter through a fake BroadcastChannel pair.

- [x] 8. Mood mapping
  - Evidence (reconciled 2026-11-25): code `src/engine/arena/mood.ts`; test `src/engine/arena/mood.test.ts` ("PROPERTY: never throws, is mirror-symmetric, and never reads or changes the tally"), file passes 6/6.
  - Pure function from `RoundView` vote share to per-creature `Emotion` (smug/panicked/furious per `docs/_handoff/INVARIANTS.md`), with property tests (deterministic, only depends on shares, never alters tally)
  - _Requirements: 5.1_

- [ ] 9. Host and voter screens
  - `ArenaPage`: contestants (from existing creatures), QR (`qrcode`) + room code, round controls, live bars, winner announcement, states
  - `ArenaVotePage`: large tap targets, vote confirmation, already-voted state, reconnect handling
  - Reuse `src/components/ui/` and tokens; accessible live regions; reduced motion; `bumpPossession('arena')` on round start
  - _Requirements: 5.2, 5.3, 6_
  - Partial (2026-11-25): done: `src/rituals/arena/ArenaPage.tsx` and `ArenaVotePage.tsx` (contestants, ticket with QR and code, round controls, `VoteBar`, result panel, error/empty/reconnecting states, `aria-live` regions, `useReducedMotion`), logic tested in `src/rituals/arena/arena.test.ts` 17/17; missing: `bumpPossession('arena')` is not called anywhere in `src/` (the `arena` weight exists in `src/engine/possession/meter.ts`).

- [ ] 10. Roast content safety
  - Reuse `moderation.playfulCheck` and `checkText` for any generated roast lines
  - _Requirements: 5.4_
  - Partial (2026-11-25): done: roast lines are fixed hand-written strings in `src/engine/arena/mood.ts` (`reactionLine`), no model output; missing: no test passes those lines through `playfulCheck` or `checkText` (`mood.test.ts` only checks they are deterministic and non-empty).

- [ ]* 11. Two-device verification (manual, recorded honestly)
  - Run `cd worker && npx wrangler dev`, host on one device, vote from a phone on the LAN; record device/browser, what worked and what failed; verify Cloudflare DO free-plan limits before any deployment
  - _Requirements: 1, 3, 4_
  - Not done (2026-11-25): no `wrangler dev` or real-phone run is recorded; `docs/_handoff/ARENA.md` says the real WebSocket upgrade and a real phone on a LAN are NOT verified.

- [ ] 12. Run the checks
  - `npx vitest run shared/arena worker src/engine/arena`, then `npm run typecheck`, `npm run lint`; report exact results
  - Partial (2026-11-25): `node node_modules/vitest/vitest.mjs run shared/arena worker src/engine/arena` gave 20/21 files, 299/303 tests passed; the 4 failures are all in `worker/src/prompts/liveAnswers.test.ts` (outside arena: guardrail-rewritten live answers exceed the 600-character limit, and a blocked claim is returned unchanged when the brand bans every hedge). All arena files passed. typecheck and lint not run in this job.
