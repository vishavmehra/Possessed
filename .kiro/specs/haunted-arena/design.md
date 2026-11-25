# Design Document - Haunted Arena

## Overview

Every rule lives in transport-agnostic shared code. `RoomEngine` parses messages, checks roles, rate limits peers, throttles tally broadcasts, and tells a thin transport shell what to do. The cloud shell is a Cloudflare Durable Object using hibernatable WebSockets; the local shell (planned: `src/engine/arena/localHost.ts`, BroadcastChannel) uses the identical engine, so cloud and local modes cannot diverge.

## Architecture

```mermaid
sequenceDiagram
  participant H as Host (ArenaPage)
  participant W as Worker router.ts
  participant D as ArenaRoom Durable Object
  participant E as shared RoomEngine
  participant V as Phone (ArenaVotePage)
  H->>W: POST /arena/new {contestants, roundMs}
  W->>D: POST /init
  D-->>H: 201 {code, hostToken}
  H->>D: WS /arena/:code/ws, hello.host
  V->>D: WS /arena/:code/ws, hello.voter(deviceId)
  D->>E: receive(peer, role, raw)
  E-->>V: welcome {room, yourSide}
  H->>D: round.start
  V->>D: vote {deviceId, side}
  E->>E: applyEvent(vote) -> tally.castVote (salted hash)
  E-->>V: ack {ok|reason}
  E-->>H: tally (<= 5 Hz) + round events
  D->>E: alarm() -> settle -> round ended
```

## Components

| Concern | Path |
|---|---|
| Vote accounting | `shared/arena/tally.ts` (`createArena`, `openRound`, `closeRound`, `castVote`, `hashDevice`, `roundResult`, `matchResult`) |
| Room state machine | `shared/arena/room.ts` (`createRoom`, `applyEvent`, `nextAlarm`, `viewOf`, `tallyMsgOf`, `verifyHost`) |
| Wire protocol, constants, room codes | `shared/arena/protocol.ts` (`ClientMsg`, `ServerMsg`, `RoomView`, `ARENA_*`, `generateRoomCode`) |
| Throttle and peer bucket | `shared/arena/throttle.ts` (`planTally`, `takeToken`) |
| Engine | `shared/arena/engine.ts` (`RoomEngine`, `EngineTransport`, `PeerRole`) |
| Durable Object | `worker/src/arena/ArenaRoom.ts`, `cf.ts` (structural types) |
| HTTP entry | `worker/src/arena/router.ts` (`handleArena`), `index.ts` |
| Pages and parts | `src/rituals/arena/{ArenaPage,ArenaVotePage,ArenaStage,ArenaTicket,VoteBar,ContestantPicker}.tsx`, hooks `useArenaHost`, `useArenaVoter`, `arenaApi.ts`, `arenaState.ts` |
| Local host and links | `src/engine/arena/localHost.ts` (`LocalRoomHost`), `links.ts` (WebSocket and BroadcastChannel links), `deviceId.ts` |
| Mood mapping | `src/engine/arena/mood.ts` (`moodsFor`, `reactionLine`; pure read of the round) |

## Data and wire format

`RoomState` is plain JSON persisted by the Durable Object. Messages: client `hello.host | hello.voter | vote | round.start | round.end | ping`; server `welcome | tally | round | ack | error | pong`. Error codes: `bad_message, too_large, unauthorized, not_host, bad_state, too_many_rounds, rate_limited, room_gone`. Sides are `A`/`B` = `contestants[0]`/`[1]`.

## Deployment requirements (applied in code, not yet deployed)

`worker/wrangler.toml` now declares `[[durable_objects.bindings]] name = "ARENA_ROOM" class_name = "ArenaRoom"` and `[[migrations]] tag = "arena-v1" new_sqlite_classes = ["ArenaRoom"]`; `worker/src/index.ts` routes `/arena*` and exports `ArenaRoom`. Not done: a deploy, a `wrangler dev` smoke test of the WebSocket upgrade, `ws: true` on the Vite `/api` proxy (dev only), and verifying current Cloudflare Durable Object free-plan limits.

## Failure handling

| Failure | Behaviour |
|---|---|
| `/arena/new` not 201 or no WS | fall back to local BroadcastChannel host, labelled |
| Malformed/oversized message | `error` reply, room unaffected |
| Host token wrong | `unauthorized` / `not_host` |
| Duplicate/late vote | `ack ok=false` with reason, tally unchanged |
| Room idle > TTL | expired; `room_gone` |

## Testing strategy

- Property (fast-check, node, no transport): model-based: any interleaving of host/voter messages keeps tally = accepted votes, at most one open round, no device id in any server message, `seq` strictly increasing, throttle never exceeds 5 Hz, token bucket never negative, room codes always match the alphabet and length rule.
- Worker: `router.ts` and `ArenaRoom.ts` with fake `DurableObjectState`/WebSocket pair from `cf.ts` types (exists in `worker/src/arena/arena.test.ts`).
- Not tested without infrastructure: real DO hibernation, real WebSockets, real phones. Record any manual run honestly; do not claim multiplayer works without two real devices.
