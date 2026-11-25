# Implementation Plan - Haunted Arena

All checkboxes are intentionally unchecked. Shared arena logic and the Durable Object code exist from the overnight Claude Code build; the local host, mood mapping, Worker wiring and both pages now exist as well (see the status table); the open work is the gaps and real-device verification. Tick a box only after a genuine Kiro task run and record it in `docs/kirojournal.md`. Verify file existence against the tree first.

## Code status (Claude Code audit, 2026-11-25)

Status column = what a Claude Code audit of the tree found on 2026-11-25. It is NOT Kiro evidence and no box below is ticked: tick a box only after a genuine Kiro task run, and record it in `docs/kirojournal.md`.

| Task | Status in the tree |
|---|---|
| 1 | Audit redone by Claude Code; Kiro still to run it as a spec task |
| 2, 4, 5 | `engine.test.ts` (includes a model-checked round suite), `tally`, `protocol`, `room` tests exist; extend |
| 3 | Gap: no `throttle.test.ts`; `engine.test.ts` has a 5 Hz throttle suite |
| 6, 6.1 | Done in code: binding, migration, routing; Durable Object and router tested with fakes in `worker/src/arena/arena.test.ts` |
| 7 | `localHost.ts` exists; gap: `localHost.test.ts` (ARENA.md asks to clear timers after `dispose()`) |
| 8 | Done: `mood.ts` + `mood.test.ts` |
| 9 | Built (`ArenaPage`, `ArenaVotePage`, parts, hooks, `arena.test.ts`); verify visually and on a phone |
| 10 | Roast copy is `reactionLine` and the creatures' own lines; confirm they pass `checkText` |
| 11 | Open: no two-device or `wrangler dev` run recorded |
| 12 | Not re-run by this audit |

Stretch tier: do not start while a core ritual spec has open P0 tasks.

- [ ] 1. Baseline audit
  - Read `shared/arena/*`, `worker/src/arena/*`, `src/rituals/arena/*`; map criteria to code; list what is missing (local host, mood, wiring, pages)
  - _Requirements: 1-6_

- [ ] 2. Model-based vote invariants
  - Extend `shared/arena/engine.test.ts` and `tally.test.ts`: fast-check random sequences of hello/vote/round.start/round.end from many peers -> tally equals accepted votes, <= 1 open round, first vote per device wins, rejections carry a `VoteReason`, no `ServerMsg` contains a device id or hash
  - _Requirements: 3.1-3.4_

- [ ] 3. Throttle and bucket
  - Create `shared/arena/throttle.test.ts` (absent on 2026-11-25; `engine.test.ts` has a 5 Hz suite): `planTally` never schedules more than `ARENA_TALLY_HZ` per second and always eventually flushes pending changes; `takeToken` never negative, refills at `BUCKET_REFILL_PER_SEC`, warns once per window
  - _Requirements: 4.1, 3.5_

- [ ] 4. Protocol and room codes
  - Extend `shared/arena/protocol.test.ts`: `generateRoomCode` always matches `RoomCode`, `normalizeRoomCode` is idempotent and rejects ambiguous characters, oversize and malformed messages rejected without throwing
  - _Requirements: 1.1, 4.4_

- [ ] 5. Room lifecycle
  - Extend `shared/arena/room.test.ts`: rounds capped at `ARENA_MAX_ROUNDS`, round closes at `nextAlarm`, host-only start/end, expired idle room, `viewOf` matches state
  - _Requirements: 2, 1.5_

- [ ] 6. Worker wiring
  - Add the Durable Object binding and `arena-v1` migration to `worker/wrangler.toml`; export `ArenaRoom` and route `/arena*` to `handleArena` in `worker/src/index.ts`
  - Files: `worker/wrangler.toml`, `worker/src/index.ts`, `worker/src/arena/*` (coordinate with the spirit-router spec owner; do not break existing routes)
  - _Requirements: 1.1, 1.2_

- [ ] 6.1 Worker tests with fakes
  - Extend `worker/src/arena/arena.test.ts` (exists; router, Durable Object routes, a full round over fake sockets, hibernation, alarms) using the structural types in `cf.ts`: create (201), duplicate code (409), view (200/404), WS hello/vote/ack flow, alarm closes a round, bad host token rejected
  - _Requirements: 1.1, 1.2, 2.2, 2.5_

- [ ] 7. Local (in-browser) host
  - `src/engine/arena/localHost.ts` exists: a BroadcastChannel transport around `RoomEngine`, same protocol, labelled "local mode"
  - Create the missing test with a fake channel pair in `src/engine/arena/localHost.test.ts`
  - _Requirements: 1.4_

- [ ] 8. Mood mapping
  - Pure function from `RoundView` vote share to per-creature `Emotion` (smug/panicked/furious per `docs/_handoff/INVARIANTS.md`), with property tests (deterministic, only depends on shares, never alters tally)
  - _Requirements: 5.1_

- [ ] 9. Host and voter screens
  - `ArenaPage`: contestants (from existing creatures), QR (`qrcode`) + room code, round controls, live bars, winner announcement, states
  - `ArenaVotePage`: large tap targets, vote confirmation, already-voted state, reconnect handling
  - Reuse `src/components/ui/` and tokens; accessible live regions; reduced motion; `bumpPossession('arena')` on round start
  - _Requirements: 5.2, 5.3, 6_

- [ ] 10. Roast content safety
  - Reuse `moderation.playfulCheck` and `checkText` for any generated roast lines
  - _Requirements: 5.4_

- [ ]* 11. Two-device verification (manual, recorded honestly)
  - Run `cd worker && npx wrangler dev`, host on one device, vote from a phone on the LAN; record device/browser, what worked and what failed; verify Cloudflare DO free-plan limits before any deployment
  - _Requirements: 1, 3, 4_

- [ ] 12. Run the checks
  - `npx vitest run shared/arena worker src/engine/arena`, then `npm run typecheck`, `npm run lint`; report exact results
