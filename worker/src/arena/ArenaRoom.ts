/**
 * ArenaRoom: one Durable Object per Haunted Arena room (named by room code). Holds the room state in
 * ctx.storage (JSON, see shared/arena/room.ts), accepts hibernatable WebSockets and delegates every rule to the
 * shared RoomEngine, so cloud rooms behave exactly like the in-browser local mode.
 *
 *   internal routes (reachable only through worker/src/arena/router.ts):
 *     POST /init   create the room (409 if the code is taken)
 *     GET  /view   public RoomView (404 if unknown)
 *     GET  /ws     WebSocket upgrade (hibernation API; the engine's clock is Date.now)
 *
 * Wrangler (SQLite-backed namespace, required on the free plan):
 *   [[durable_objects.bindings]]  name = "ARENA_ROOM"  class_name = "ArenaRoom"
 *   [[migrations]]  tag = "arena-v1"  new_sqlite_classes = ["ArenaRoom"]
 */
import { RoomEngine, type EngineTransport, type PeerRole } from '../../../shared/arena/engine'
import { ArenaContestant, HostToken, RoomCode, encodeMsg, type ServerMsg } from '../../../shared/arena/protocol'
import { createRoom, parseRoomState, type RoomState } from '../../../shared/arena/room'
import { z } from 'zod'
import { WS_OPEN, type DurableObjectStateLike, type HibernatableWebSocket, type WebSocketPairCtor } from './cf'

/** hard ceiling on simultaneous sockets in one room (host + phones) */
export const MAX_SOCKETS_PER_ROOM = 300
/** simultaneous sockets from one network source (SECURITY-REVIEW finding 3); matches ARENA_MAX_VOTES_PER_SOURCE */
export const ARENA_MAX_SOCKETS_PER_SOURCE = 32
/** internal header the router sets to a salted hash of the caller's IP; any client-sent value is overwritten there */
export const ARENA_SOURCE_HEADER = 'x-arena-source'
const STORAGE_KEY = 'room'

interface Attachment {
  readonly id: string
  readonly role: PeerRole
  /** device id this socket is bound to; kept here so the binding survives hibernation (finding 8) */
  readonly device?: string
  /** network-source key from ARENA_SOURCE_HEADER (finding 3) */
  readonly source?: string
}

/** the router sends a 16-hex-char hashIp; a missing or oversized value is ignored (no per-source caps) */
const SourceKey = z.string().min(1).max(64)

const InitBody = z.object({
  code: RoomCode,
  hostToken: HostToken,
  contestants: z.tuple([ArenaContestant, ArenaContestant]),
  roundMs: z.number().int().optional(),
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}

export class ArenaRoom {
  private engine: RoomEngine | null = null
  /** peers that already closed; excluded from the audience while their close event is still in flight */
  private readonly gone = new Set<string>()

  constructor(
    private readonly ctx: DurableObjectStateLike,
    _env?: unknown,
  ) {
    void ctx.blockConcurrencyWhile(async () => {
      const state = parseRoomState(await ctx.storage.get(STORAGE_KEY))
      if (state) {
        this.engine = this.makeEngine(state)
        this.engine.arm()
      }
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/init' && request.method === 'POST') {
      if (this.engine) return json({ error: 'exists' }, 409)
      const body = InitBody.safeParse(await request.json().catch(() => null))
      if (!body.success || body.data.contestants[0].id === body.data.contestants[1].id) return json({ error: 'invalid' }, 400)
      const roundMs = body.data.roundMs
      const state = createRoom({ code: body.data.code, contestants: body.data.contestants, hostToken: body.data.hostToken, ...(roundMs !== undefined && { roundMs }) }, Date.now())
      await this.ctx.storage.put(STORAGE_KEY, state)
      this.engine = this.makeEngine(state)
      this.engine.arm()
      return json({ ok: true }, 201)
    }

    if (url.pathname === '/view' && request.method === 'GET') {
      return this.engine ? json({ room: this.engine.view() }, 200) : json({ error: 'not_found' }, 404)
    }

    if (url.pathname === '/ws') {
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket upgrade', { status: 426 })
      if (!this.engine) return json({ error: 'not_found' }, 404)
      const sockets = this.ctx.getWebSockets()
      if (sockets.length >= MAX_SOCKETS_PER_ROOM) return json({ error: 'room_full' }, 503)
      const rawSource = request.headers.get(ARENA_SOURCE_HEADER)
      const source = rawSource !== null && SourceKey.safeParse(rawSource).success ? rawSource : undefined
      if (source !== undefined && sockets.filter((ws) => this.attachmentOf(ws).source === source).length >= ARENA_MAX_SOCKETS_PER_SOURCE) {
        return json({ error: 'too_many_connections' }, 503)
      }
      const Pair = (globalThis as unknown as { WebSocketPair: WebSocketPairCtor }).WebSocketPair
      const pair = new Pair()
      const [client, server] = [pair[0], pair[1]]
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment({ id: crypto.randomUUID(), role: null, ...(source !== undefined && { source }) } satisfies Attachment)
      return new Response(null, { status: 101, webSocket: client } as ResponseInit)
    }

    return json({ error: 'not_found' }, 404)
  }

  /* ───────────── hibernation API handlers ───────────── */

  webSocketMessage(ws: HibernatableWebSocket, message: string | ArrayBuffer): void {
    if (!this.engine) {
      ws.close(1011, 'room gone')
      return
    }
    const att = this.attachmentOf(ws)
    // a binary frame is passed through as a non-string, which the protocol parser rejects as bad_json
    this.engine.receive(att.id, att.role, typeof message === 'string' ? message : null, {
      ...(att.device !== undefined && { device: att.device }),
      ...(att.source !== undefined && { source: att.source }),
    })
  }

  webSocketClose(ws: HibernatableWebSocket, code: number, reason: string): void {
    this.drop(ws)
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason)
    } catch {
      /* already closed */
    }
  }

  webSocketError(ws: HibernatableWebSocket): void {
    this.drop(ws)
  }

  alarm(): void {
    this.engine?.alarm()
  }

  /* ───────────── internals ───────────── */

  private drop(ws: HibernatableWebSocket): void {
    const att = this.attachmentOf(ws)
    // Forget ids whose sockets the runtime no longer lists, so the set stays bounded (finding 9). The socket being
    // dropped now may still be listed until its close completes, which is why it is added after the prune.
    if (this.gone.size > 0) {
      const listed = new Set(this.ctx.getWebSockets().map((s) => this.attachmentOf(s).id))
      for (const id of this.gone) if (!listed.has(id)) this.gone.delete(id)
    }
    this.gone.add(att.id)
    this.engine?.leave(att.id, att.role)
  }

  private attachmentOf(ws: HibernatableWebSocket): Attachment {
    const a = ws.deserializeAttachment() as Partial<Attachment> | null
    return {
      id: typeof a?.id === 'string' ? a.id : 'unknown',
      role: a?.role === 'host' || a?.role === 'voter' ? a.role : null,
      ...(typeof a?.device === 'string' && { device: a.device }),
      ...(typeof a?.source === 'string' && { source: a.source }),
    }
  }

  /** rewrite part of a live socket's attachment, keeping the rest (role, device and source must all survive) */
  private patchAttachment(peerId: string, patch: Partial<Pick<Attachment, 'role' | 'device'>>): void {
    const hit = this.live().find((p) => p.att.id === peerId)
    hit?.ws.serializeAttachment({ ...hit.att, ...patch } satisfies Attachment)
  }

  private live(): Array<{ ws: HibernatableWebSocket; att: Attachment }> {
    return this.ctx
      .getWebSockets()
      .map((ws) => ({ ws, att: this.attachmentOf(ws) }))
      .filter(({ ws, att }) => ws.readyState === WS_OPEN && !this.gone.has(att.id))
  }

  private makeEngine(state: RoomState): RoomEngine {
    const sendRaw = (ws: HibernatableWebSocket, data: string) => {
      try {
        ws.send(data)
      } catch {
        /* socket died mid-send; its close event will clean up */
      }
    }
    const transport: EngineTransport = {
      send: (peerId, msg: ServerMsg) => {
        const hit = this.live().find((p) => p.att.id === peerId)
        if (hit) sendRaw(hit.ws, encodeMsg(msg))
      },
      broadcast: (msg: ServerMsg) => {
        const data = encodeMsg(msg)
        for (const { ws, att } of this.live()) if (att.role) sendRaw(ws, data)
      },
      setRole: (peerId, role) => this.patchAttachment(peerId, { role }),
      setDevice: (peerId, device) => this.patchAttachment(peerId, { device }),
      audience: () => this.live().filter((p) => p.att.role === 'voter').length,
      persist: (s) => {
        void this.ctx.storage.put(STORAGE_KEY, s).catch(() => undefined)
      },
      setAlarm: (at) => {
        void this.ctx.storage.setAlarm(at).catch(() => undefined)
      },
      schedule: (ms, fn) => {
        setTimeout(fn, ms)
      },
      closePeer: (peerId, code, reason) => {
        const hit = this.live().find((p) => p.att.id === peerId)
        try {
          hit?.ws.close(code, reason)
        } catch {
          /* already closed */
        }
      },
      expire: () => {
        for (const { ws } of this.live()) {
          try {
            ws.close(1001, 'room expired')
          } catch {
            /* ignore */
          }
        }
        this.engine = null
        void this.ctx.storage.deleteAll().catch(() => undefined)
      },
    }
    return new RoomEngine(state, transport, Date.now)
  }
}

