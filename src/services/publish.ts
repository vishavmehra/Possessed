/**
 * Publish to the shelf, client side. Talks to worker/src/publish through the same base URL as the Spirit client.
 *
 *   const r = await publishClient.publish(input, cutoutBlob)            // ONLY after the owner presses Publish
 *   await publishClient.unpublish(r.creature.id, r.deleteToken)         // the token is kept on this device
 *   const pc = await publishClient.get(id); const img = await publishClient.image(id)   // a shopper's phone
 *
 * Every failure is a PublishError with a stable `code` and a message fit to show as is. Nothing here uploads a camera
 * frame: the only picture that leaves the device is the cut-out `prepareCutout` re-encodes (which also drops metadata).
 */
import { PUBLISH_IMAGE_MAX_BYTES, PublishResult, PublishedCreature, PublishedId, SpiritErrorBody, spiritEnvelope } from '@shared/schemas'
import type { ImageRef, PublishedCreatureInput } from '@shared/schemas'
import { z } from 'zod'

const DEFAULT_BASE: string = (import.meta.env?.VITE_SPIRIT_URL as string | undefined)?.trim() || '/api'
const Deleted = z.object({ deleted: z.literal(true) })

export type PublishErrorCode = 'INVALID_INPUT' | 'TOO_LARGE' | 'UNSUPPORTED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'NOT_FOUND' | 'FORBIDDEN' | 'OFFLINE' | 'SERVER' | 'ABORTED'

export class PublishError extends Error {
  readonly code: PublishErrorCode
  readonly retryAfterSec?: number
  constructor(code: PublishErrorCode, message: string, retryAfterSec?: number) {
    super(message)
    this.name = 'PublishError'
    this.code = code
    this.retryAfterSec = retryAfterSec
  }
}

const DEFAULT_MESSAGE: Record<PublishErrorCode, string> = {
  INVALID_INPUT: 'This creature cannot be put on the shelf as it is.',
  TOO_LARGE: 'The picture is too big for the shelf even after shrinking it.',
  UNSUPPORTED: 'The shelf only takes PNG or WebP pictures.',
  RATE_LIMITED: 'Too many creatures published from here. Try again later.',
  UNAVAILABLE: 'Publishing is unavailable on this server right now. The creature still works on this device.',
  NOT_FOUND: 'This creature is no longer on the shelf.',
  FORBIDDEN: 'This device cannot change that shelf copy.',
  OFFLINE: 'You are offline. Reconnect and try again.',
  SERVER: 'The spirit realm stumbled. Try again.',
  ABORTED: 'Cancelled.',
}

const STATUS_CODE: Record<number, PublishErrorCode> = { 400: 'INVALID_INPUT', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 413: 'TOO_LARGE', 415: 'UNSUPPORTED', 429: 'RATE_LIMITED', 503: 'UNAVAILABLE' }

/** maps an HTTP failure to a PublishError, keeping the Worker's human message when it sent one */
export function errorFromResponse(status: number, body: unknown, retryAfter?: string | null): PublishError {
  const code = STATUS_CODE[status] ?? 'SERVER'
  const parsed = SpiritErrorBody.safeParse(body)
  const ra = Number(retryAfter)
  // a 404 / 403 / 400 message from the Worker is already plain language; a 5xx never leaks through
  const message = parsed.success && code !== 'SERVER' ? parsed.data.error.message : DEFAULT_MESSAGE[code]
  return new PublishError(code, message, Number.isFinite(ra) && ra > 0 ? ra : undefined)
}

export interface PublishClientOptions {
  /** default: VITE_SPIRIT_URL when the build sets it, else '/api' */
  baseUrl?: string
  fetchImpl?: typeof fetch
}

export function createPublishClient(opts: PublishClientOptions = {}) {
  const base = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '')
  const doFetch: typeof fetch = opts.fetchImpl ?? ((i, init) => fetch(i, init))

  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    let res: Response
    try {
      res = await doFetch(`${base}${path}`, { credentials: 'omit', ...init })
    } catch {
      if (init.signal?.aborted) throw new PublishError('ABORTED', DEFAULT_MESSAGE.ABORTED)
      throw new PublishError('OFFLINE', DEFAULT_MESSAGE.OFFLINE)
    }
    if (!res.ok) throw errorFromResponse(res.status, await res.json().catch(() => undefined), res.headers.get('retry-after'))
    return res
  }
  async function data<T extends z.ZodType>(res: Response, schema: T): Promise<z.infer<T>> {
    const p = spiritEnvelope(schema).safeParse(await res.json().catch(() => undefined))
    if (!p.success) throw new PublishError('SERVER', DEFAULT_MESSAGE.SERVER)
    return (p.data as { data: z.infer<T> }).data
  }

  return {
    /** Uploads the snapshot + picture. With `update`, replaces that shelf copy in place (the printed link keeps working). */
    async publish(input: PublishedCreatureInput, image: Blob, o: { update?: { id: string; deleteToken: string }; signal?: AbortSignal } = {}): Promise<PublishResult> {
      if (image.size === 0) throw new PublishError('INVALID_INPUT', 'The cut-out picture is empty.')
      if (image.size > PUBLISH_IMAGE_MAX_BYTES) throw new PublishError('TOO_LARGE', DEFAULT_MESSAGE.TOO_LARGE)
      if (image.type !== 'image/png' && image.type !== 'image/webp') throw new PublishError('UNSUPPORTED', DEFAULT_MESSAGE.UNSUPPORTED)
      if (o.signal?.aborted) throw new PublishError('ABORTED', DEFAULT_MESSAGE.ABORTED)
      const form = new FormData()
      form.set('meta', JSON.stringify(input))
      form.set('image', image, image.type === 'image/webp' ? 'cutout.webp' : 'cutout.png')
      if (o.update) {
        form.set('updateId', o.update.id)
        form.set('deleteToken', o.update.deleteToken)
      }
      return data(await call('/publish', { method: 'POST', body: form, signal: o.signal, headers: { accept: 'application/json' } }), PublishResult)
    },

    /** the public snapshot for /h/:id; a malformed id is NOT_FOUND without a request */
    async get(id: string, o: { signal?: AbortSignal } = {}): Promise<PublishedCreature> {
      if (!PublishedId.safeParse(id).success) throw new PublishError('NOT_FOUND', DEFAULT_MESSAGE.NOT_FOUND)
      return data(await call(`/publish/${id}`, { signal: o.signal, headers: { accept: 'application/json' } }), PublishedCreature)
    },

    /**
     * the cut-out picture as a Blob (the page turns it into an object URL, so the canvas is never tainted).
     * `version` (the snapshot's createdAt) is only a cache key: the browser may keep the picture, never a newer copy's old one.
     */
    async image(id: string, o: { signal?: AbortSignal; version?: string } = {}): Promise<Blob> {
      if (!PublishedId.safeParse(id).success) throw new PublishError('NOT_FOUND', DEFAULT_MESSAGE.NOT_FOUND)
      return (await call(`/publish/${id}/image${o.version ? `?v=${encodeURIComponent(o.version)}` : ''}`, { signal: o.signal })).blob()
    },

    /** removes the shelf copy; needs the deleteToken returned by publish */
    async unpublish(id: string, deleteToken: string): Promise<void> {
      if (!PublishedId.safeParse(id).success) throw new PublishError('NOT_FOUND', DEFAULT_MESSAGE.NOT_FOUND)
      await data(await call(`/publish/${id}/delete`, { method: 'POST', body: JSON.stringify({ deleteToken }), headers: { 'content-type': 'application/json', accept: 'application/json' } }), Deleted)
    },
  }
}

export const publishClient = createPublishClient()

/* ───────────── what this device remembers about a published creature ───────────── */

/** db.settings key. The record holds the unpublish key, so it never leaves this device. */
export const publishRecordKey = (creatureId: string) => `haunt.publish.${creatureId}`

export const PublishRecord = z.object({
  id: PublishedId,
  deleteToken: z.string().min(20).max(64),
  publishedAt: z.string(),
  /** keys of the label facts that went on the shelf (to pre-tick them on the next update) */
  factKeys: z.array(z.string()),
})
export type PublishRecord = z.infer<typeof PublishRecord>

const getDb = async () => (await import('@/services/db')).db

export async function readPublishRecord(creatureId: string): Promise<PublishRecord | null> {
  const p = PublishRecord.safeParse((await (await getDb()).settings.get(publishRecordKey(creatureId)))?.value)
  return p.success ? p.data : null
}
export async function writePublishRecord(creatureId: string, rec: PublishRecord): Promise<void> {
  await (await getDb()).settings.put({ key: publishRecordKey(creatureId), value: rec })
}
export async function clearPublishRecord(creatureId: string): Promise<void> {
  await (await getDb()).settings.delete(publishRecordKey(creatureId))
}

/**
 * Takes a creature's shelf copy down if this device published it. For Exorcise and any other place that deletes a
 * creature: call it BEFORE the local delete, because the unpublish key lives only in this record. Never throws.
 *   unpublished = the public copy is gone (or already was) and the record is cleared
 *   kept        = the server could not be reached, the record stays so the owner can retry
 *   none        = this device never published it
 */
export async function unpublishIfPublished(creatureId: string, client = publishClient): Promise<'none' | 'unpublished' | 'kept'> {
  try {
    const rec = await readPublishRecord(creatureId)
    if (!rec) return 'none'
    try {
      await client.unpublish(rec.id, rec.deleteToken)
    } catch (e) {
      if (!(e instanceof PublishError && e.code === 'NOT_FOUND')) return 'kept'
    }
    await clearPublishRecord(creatureId)
    return 'unpublished'
  } catch {
    return 'kept'
  }
}

/* ───────────── the cut-out picture ───────────── */

/** the longest edge tried first, then smaller until the file fits PUBLISH_IMAGE_MAX_BYTES */
const EDGES = [1024, 768, 512, 384]

/** Pure: the sizes to try for a w x h picture (never upscaled, no duplicates). */
export function cutoutSizes(w: number, h: number): Array<{ w: number; h: number }> {
  const long = Math.max(w, h)
  const out: Array<{ w: number; h: number }> = []
  for (const edge of EDGES) {
    const scale = Math.min(1, edge / long)
    const s = { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
    if (!out.some((o) => o.w === s.w && o.h === s.h)) out.push(s)
  }
  return out
}

async function readCutout(ref: ImageRef): Promise<Blob> {
  if (ref.kind === 'blob') {
    const blob = (await (await getDb()).blobs.get(ref.blobId))?.blob
    if (!blob) throw new PublishError('INVALID_INPUT', 'The cut-out picture is missing from this device.')
    return blob
  }
  const res = await fetch(ref.url).catch(() => null)
  if (!res?.ok) throw new PublishError('INVALID_INPUT', 'The cut-out picture could not be read.')
  return res.blob()
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((r) => c.toBlob(r, type, quality))

/**
 * The product cut-out as the picture that goes on the shelf: decoded, re-drawn (this drops any metadata) and encoded
 * as PNG, or WebP when PNG is too big, shrinking until it fits the 2 MB limit. Needs a browser.
 */
export async function prepareCutout(ref: ImageRef): Promise<{ blob: Blob; w: number; h: number }> {
  const src = await readCutout(ref)
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(src)
  } catch {
    throw new PublishError('INVALID_INPUT', 'The cut-out picture could not be decoded.')
  }
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new PublishError('INVALID_INPUT', 'Canvas is not available in this browser.')
    for (const size of cutoutSizes(bmp.width, bmp.height)) {
      canvas.width = size.w
      canvas.height = size.h
      ctx.clearRect(0, 0, size.w, size.h)
      ctx.drawImage(bmp, 0, 0, size.w, size.h)
      for (const [type, q] of [['image/png', undefined], ['image/webp', 0.9]] as const) {
        const blob = await toBlob(canvas, type, q)
        // a browser without WebP encoding answers with a PNG: both are accepted, anything else is skipped
        if (blob && (blob.type === 'image/png' || blob.type === 'image/webp') && blob.size <= PUBLISH_IMAGE_MAX_BYTES) return { blob, w: size.w, h: size.h }
      }
    }
    throw new PublishError('TOO_LARGE', DEFAULT_MESSAGE.TOO_LARGE)
  } finally {
    bmp.close()
  }
}
