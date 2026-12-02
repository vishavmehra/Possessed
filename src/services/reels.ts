/**
 * Shareable reels client (F31, docs/06 §7.10). Talks to worker/src/reels through the same base URL as the Spirit client.
 *
 *   const r = await uploadReel(mp4Blob, input, { onProgress, signal })   // ONLY after the creator presses Share
 *   shareUrl(r.path)                                                       // https://<site>/r/<id>
 *   const meta = await getReelMeta(id)                                     // public page
 *
 * Every failure is a ReelShareError with a stable `code` and a message fit to show as is. Upload uses
 * XMLHttpRequest because fetch cannot report upload progress.
 */
import { REEL_MAX_BYTES, ReelId, ReelShareInput, ReelShareMeta, ReelShareResult, ReelStats, SpiritErrorBody, spiritEnvelope } from '@shared/schemas'
import type { ReelEvent } from '@shared/schemas'
import { z } from 'zod'

const Counted = z.object({ counted: z.boolean() })
const Deleted = z.object({ deleted: z.literal(true) })

const DEFAULT_BASE: string = (import.meta.env?.VITE_SPIRIT_URL as string | undefined)?.trim() || '/api'

/** what becomes public when the creator presses Share (show it next to the button) */
export const SHARE_PRIVACY_NOTE =
  'Sharing uploads this video with its creature name, personality, caption and format. Anyone with the link can watch it. Nothing else from your Crypt, camera or device leaves this browser. You can unshare it later, but people who already saved a copy keep it.'

export type ReelShareErrorCode = 'INVALID_INPUT' | 'NOT_MP4' | 'TOO_LARGE' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'NOT_FOUND' | 'FORBIDDEN' | 'OFFLINE' | 'SERVER' | 'ABORTED'

export class ReelShareError extends Error {
  readonly code: ReelShareErrorCode
  readonly retryAfterSec?: number
  constructor(code: ReelShareErrorCode, message: string, retryAfterSec?: number) {
    super(message)
    this.name = 'ReelShareError'
    this.code = code
    this.retryAfterSec = retryAfterSec
  }
}

export interface UploadProgress {
  loaded: number
  total: number
  /** 0..1 */
  fraction: number
}

export interface ReelClientOptions {
  /** default: VITE_SPIRIT_URL when the build sets it, else '/api' */
  baseUrl?: string
  fetchImpl?: typeof fetch
  /** XMLHttpRequest factory (tests) */
  xhr?: () => XMLHttpRequest
}

const DEFAULT_MESSAGE: Record<ReelShareErrorCode, string> = {
  INVALID_INPUT: 'This reel cannot be shared as it is.',
  NOT_MP4: 'Only MP4 reels can be shared.',
  TOO_LARGE: `A shared reel can be at most ${REEL_MAX_BYTES / 1024 / 1024} MB.`,
  RATE_LIMITED: 'Too many shares from here. Try again later.',
  UNAVAILABLE: 'Reel sharing is unavailable right now.',
  NOT_FOUND: 'This reel was not found. It may have been unshared.',
  FORBIDDEN: 'This link cannot change that reel.',
  OFFLINE: 'You are offline. Reconnect and try again.',
  SERVER: 'The spirit realm stumbled. Try again.',
  ABORTED: 'Sharing was cancelled.',
}

const STATUS_CODE: Record<number, ReelShareErrorCode> = { 400: 'INVALID_INPUT', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 413: 'TOO_LARGE', 415: 'NOT_MP4', 429: 'RATE_LIMITED', 503: 'UNAVAILABLE' }

/** maps an HTTP failure to a ReelShareError, keeping the Worker's human message when it sent one */
export function errorFromResponse(status: number, body: unknown, retryAfter?: string | null): ReelShareError {
  const code = status === 0 ? 'OFFLINE' : (STATUS_CODE[status] ?? 'SERVER')
  const parsed = SpiritErrorBody.safeParse(body)
  const ra = Number(retryAfter)
  return new ReelShareError(code, parsed.success ? parsed.data.error.message : DEFAULT_MESSAGE[code], Number.isFinite(ra) && ra > 0 ? ra : undefined)
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function createReelClient(opts: ReelClientOptions = {}) {
  const base = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '')
  const doFetch: typeof fetch = opts.fetchImpl ?? ((i, init) => fetch(i, init))
  const newXhr = opts.xhr ?? (() => new XMLHttpRequest())

  async function getJson<T extends z.ZodType>(path: string, schema: T, init: RequestInit = {}): Promise<z.infer<T>> {
    let res: Response
    try {
      res = await doFetch(`${base}${path}`, { credentials: 'omit', ...init, headers: { accept: 'application/json', ...init.headers } })
    } catch {
      if (init.signal?.aborted) throw new ReelShareError('ABORTED', DEFAULT_MESSAGE.ABORTED)
      throw new ReelShareError('OFFLINE', DEFAULT_MESSAGE.OFFLINE)
    }
    const body: unknown = await res.json().catch(() => undefined)
    if (!res.ok) throw errorFromResponse(res.status, body, res.headers.get('retry-after'))
    const p = spiritEnvelope(schema).safeParse(body)
    if (!p.success) throw new ReelShareError('SERVER', DEFAULT_MESSAGE.SERVER)
    return (p.data as { data: z.infer<T> }).data
  }

  /** Uploads one finished MP4. Call ONLY from an explicit Share action (privacy: docs/16, SHARE_PRIVACY_NOTE). */
  function uploadReel(video: Blob, input: ReelShareInput, o: { signal?: AbortSignal; onProgress?: (p: UploadProgress) => void } = {}): Promise<ReelShareResult> {
    const meta = ReelShareInput.safeParse(input)
    if (!meta.success) return Promise.reject(new ReelShareError('INVALID_INPUT', `${DEFAULT_MESSAGE.INVALID_INPUT} (${meta.error.issues[0]?.path.join('.') || 'details'})`))
    if (video.size === 0) return Promise.reject(new ReelShareError('INVALID_INPUT', 'The reel file is empty.'))
    if (video.type && !video.type.toLowerCase().startsWith('video/mp4')) return Promise.reject(new ReelShareError('NOT_MP4', 'Only MP4 reels can be shared. This browser exported a different format.'))
    if (video.size > REEL_MAX_BYTES) {
      return Promise.reject(new ReelShareError('TOO_LARGE', `This reel is ${(video.size / 1024 / 1024).toFixed(1)} MB. Sharing allows up to ${REEL_MAX_BYTES / 1024 / 1024} MB.`))
    }
    if (o.signal?.aborted) return Promise.reject(new ReelShareError('ABORTED', DEFAULT_MESSAGE.ABORTED))

    return new Promise<ReelShareResult>((resolve, reject) => {
      const xhr = newXhr()
      const onAbort = () => xhr.abort()
      const done = (fn: () => void) => {
        o.signal?.removeEventListener('abort', onAbort)
        fn()
      }
      xhr.open('POST', `${base}/reels/upload?meta=${encodeURIComponent(JSON.stringify(meta.data))}`)
      xhr.setRequestHeader('content-type', 'video/mp4')
      xhr.setRequestHeader('accept', 'application/json')
      xhr.timeout = 180_000
      xhr.upload.onprogress = (e) => {
        const total = e.lengthComputable && e.total > 0 ? e.total : video.size
        o.onProgress?.({ loaded: e.loaded, total, fraction: Math.min(1, e.loaded / total) })
      }
      xhr.onload = () =>
        done(() => {
          const body = parseJson(xhr.responseText)
          if (xhr.status < 200 || xhr.status >= 300) return reject(errorFromResponse(xhr.status, body, xhr.getResponseHeader('retry-after')))
          const p = spiritEnvelope(ReelShareResult).safeParse(body)
          if (!p.success) return reject(new ReelShareError('SERVER', DEFAULT_MESSAGE.SERVER))
          o.onProgress?.({ loaded: video.size, total: video.size, fraction: 1 })
          resolve(p.data.data)
        })
      xhr.onerror = () => done(() => reject(new ReelShareError('OFFLINE', 'The upload could not reach Possessed. Check your connection and try again.')))
      xhr.ontimeout = () => done(() => reject(new ReelShareError('OFFLINE', 'The upload took too long. Check your connection and try again.')))
      xhr.onabort = () => done(() => reject(new ReelShareError('ABORTED', DEFAULT_MESSAGE.ABORTED)))
      o.signal?.addEventListener('abort', onAbort)
      xhr.send(video)
    })
  }

  return {
    uploadReel,

    /** public metadata for /r/:id; malformed ids are NOT_FOUND without a request */
    getReelMeta(id: string, o: { signal?: AbortSignal } = {}): Promise<ReelShareMeta> {
      if (!ReelId.safeParse(id).success) return Promise.reject(new ReelShareError('NOT_FOUND', DEFAULT_MESSAGE.NOT_FOUND))
      return getJson(`/reels/${id}/meta`, ReelShareMeta, { signal: o.signal })
    },

    /** the MP4 URL for a <video src> (range requests are served) */
    reelVideoUrl: (id: string) => `${base}/reels/${encodeURIComponent(id)}/video`,

    /** counts a page view or a play (attention, never sales). Never throws; resolves to whether it was counted. */
    async recordReelEvent(id: string, type: ReelEvent): Promise<boolean> {
      if (!ReelId.safeParse(id).success) return false
      try {
        const data = await getJson(`/reels/${id}/event`, Counted, {
          method: 'POST',
          body: JSON.stringify({ type }),
          headers: { 'content-type': 'application/json' },
          keepalive: true,
        })
        return data.counted
      } catch {
        return false
      }
    },

    /** removes a shared reel; needs the deleteToken returned by uploadReel */
    async unshareReel(id: string, deleteToken: string): Promise<void> {
      if (!ReelId.safeParse(id).success) throw new ReelShareError('NOT_FOUND', DEFAULT_MESSAGE.NOT_FOUND)
      await getJson(`/reels/${id}/delete`, Deleted, { method: 'POST', body: JSON.stringify({ deleteToken }), headers: { 'content-type': 'application/json' } })
    },

    /** impressions + plays per format and hook style, for Reels That Learn (F53) */
    getReelStats: (o: { signal?: AbortSignal } = {}): Promise<ReelStats> => getJson('/reels/stats', ReelStats, { signal: o.signal }),
  }
}

/** the default client (same base URL as the Spirit client) */
export const reelClient = createReelClient()
export const { uploadReel, getReelMeta, reelVideoUrl, recordReelEvent, unshareReel, getReelStats } = reelClient

/** absolute public link for a share path such as `/r/<id>` (the site origin, not the API origin) */
export function shareUrl(path: string, origin: string = globalThis.location?.origin ?? ''): string {
  return `${origin.replace(/\/+$/, '')}${path}`
}
