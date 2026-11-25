/**
 * Client transports for the Arena. A link speaks the shared protocol (shared/arena/protocol.ts) to ONE room and
 * reports honest status. Two implementations:
 *   createWsLink          WebSocket to the Durable Object, reconnect with exponential backoff + jitter
 *   createLocalVoterLink  BroadcastChannel to a LocalRoomHost running in another tab of this browser ("local mode")
 * The host tab itself talks to its LocalRoomHost in-process (localHost.ts connectSelf).
 */
import { encodeMsg, parseServerMsg, type ClientMsg, type ServerMsg } from '@shared/arena/protocol'

export type LinkStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface LinkHandlers {
  onMessage(msg: ServerMsg): void
  onStatus(status: LinkStatus): void
}

export interface ArenaLink {
  /** false when the message could not be sent right now (not connected) */
  send(msg: ClientMsg): boolean
  close(): void
}

/** 0.5-1.0 x min(8 s, 500 ms * 2^attempt): spreads a reconnect stampede after a server blip. */
export function backoffDelay(attempt: number, rand: () => number = Math.random): number {
  const base = Math.min(8000, 500 * 2 ** Math.max(0, attempt))
  return Math.round(base / 2 + (rand() * base) / 2)
}

export const channelName = (code: string) => `possessed-arena:${code}`

export const randomId = (): string => {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  const b = new Uint8Array(16)
  c?.getRandomValues?.(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') || Math.random().toString(36).slice(2)
}

/* ───────────────────────── WebSocket ───────────────────────── */

export interface WsLinkOptions {
  url: string
  /** sent on every (re)connect */
  hello: ClientMsg
  WebSocketCtor?: typeof WebSocket
  /** consecutive failed connects before giving up and reporting `closed` (default 12, about 1.5 minutes) */
  maxAttempts?: number
  rand?: () => number
}

export function createWsLink(opts: WsLinkOptions, h: LinkHandlers): ArenaLink {
  const Ctor = opts.WebSocketCtor ?? WebSocket
  const maxAttempts = opts.maxAttempts ?? 12
  let ws: WebSocket | null = null
  let closed = false
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const schedule = () => {
    if (closed) return
    if (attempt >= maxAttempts) {
      closed = true
      h.onStatus('closed')
      return
    }
    h.onStatus('reconnecting')
    timer = setTimeout(connect, backoffDelay(attempt++, opts.rand))
  }

  const connect = () => {
    if (closed) return
    let sock: WebSocket
    try {
      sock = new Ctor(opts.url)
    } catch {
      schedule()
      return
    }
    ws = sock
    sock.onopen = () => {
      try {
        sock.send(encodeMsg(opts.hello))
      } catch {
        /* close handler reschedules */
      }
    }
    sock.onmessage = (e: MessageEvent) => {
      const parsed = parseServerMsg(e.data)
      if (!parsed.ok) return
      if (parsed.msg.t === 'welcome') {
        attempt = 0
        h.onStatus('open') // "open" means the server accepted our hello, not merely that the socket connected
      }
      h.onMessage(parsed.msg)
    }
    sock.onclose = () => {
      if (ws === sock) ws = null
      if (!closed) schedule()
    }
    sock.onerror = () => {
      /* a close event always follows; reconnect is handled there */
    }
  }

  h.onStatus('connecting')
  connect()

  return {
    send(msg) {
      if (!ws || ws.readyState !== 1) return false
      try {
        ws.send(encodeMsg(msg))
        return true
      } catch {
        return false
      }
    },
    close() {
      closed = true
      clearTimeout(timer)
      try {
        ws?.close(1000, 'bye')
      } catch {
        /* ignore */
      }
      ws = null
      h.onStatus('closed')
    },
  }
}

/* ───────────────────────── BroadcastChannel (local mode, phone side) ───────────────────────── */

export const LOCAL_PING_MS = 1500
export const LOCAL_SILENCE_MS = 9000

export interface LocalLinkOptions {
  now?: () => number
}

/** Envelope between tabs. `raw` is always the JSON wire string so the host validates it exactly like a socket frame. */
export type LocalEnvelope = { k: 'c2s'; from: string; raw: string } | { k: 's2c'; to: string; raw: string } | { k: 'bye'; from: string }

export function createLocalVoterLink(code: string, hello: ClientMsg, h: LinkHandlers, opts: LocalLinkOptions = {}): ArenaLink {
  const now = opts.now ?? Date.now
  const me = randomId()
  const ch = new BroadcastChannel(channelName(code))
  let welcomed = false
  let lastHeard = now()
  let closed = false

  const post = (m: ClientMsg) => ch.postMessage({ k: 'c2s', from: me, raw: encodeMsg(m) } satisfies LocalEnvelope)

  ch.onmessage = (e: MessageEvent<LocalEnvelope>) => {
    const d = e.data
    if (!d || d.k !== 's2c' || (d.to !== me && d.to !== '*')) return
    const parsed = parseServerMsg(d.raw)
    if (!parsed.ok) return
    lastHeard = now()
    if (parsed.msg.t === 'welcome') {
      welcomed = true
      h.onStatus('open')
    }
    h.onMessage(parsed.msg)
  }

  // Say hello until the host answers (it may not be listening yet), then ping as a heartbeat and watch for silence.
  const timer = setInterval(() => {
    if (closed) return
    if (!welcomed) {
      post(hello)
      return
    }
    post({ t: 'ping' })
    if (now() - lastHeard > LOCAL_SILENCE_MS) {
      welcomed = false
      h.onStatus('reconnecting')
    }
  }, LOCAL_PING_MS)

  const onHide = () => {
    if (!closed) ch.postMessage({ k: 'bye', from: me } satisfies LocalEnvelope)
  }
  globalThis.addEventListener?.('pagehide', onHide)

  h.onStatus('connecting')
  post(hello)

  return {
    send(msg) {
      if (closed || !welcomed) return false
      post(msg)
      return true
    },
    close() {
      if (closed) return
      onHide()
      closed = true
      clearInterval(timer)
      globalThis.removeEventListener?.('pagehide', onHide)
      ch.close()
      h.onStatus('closed')
    },
  }
}

export const hasBroadcastChannel = (): boolean => typeof BroadcastChannel !== 'undefined'
