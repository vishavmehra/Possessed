/**
 * Shelf Séance controller: photo -> marks or search -> detection (src/engine/shelf) -> review -> awaken in turn.
 * Every side effect lives here (decode, segmenter, worker, encode, Spirit, Dexie, sounds); the page only renders.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { acquireSegmenter, releaseSegmenter } from '@/engine/vision/pipeline'
import { loadImageFile } from '@/engine/vision/capture'
import { blobToBase64, encodeJpeg, encodePng } from '@/engine/vision/browser'
import { maskToGrayRGBA } from '@/engine/vision/mask'
import { processMask, type ProcessInput, type ProcessResult } from '@/engine/vision/process'
import { toIdentifyRequest } from '@/engine/vision/identify'
import { VisionError, type PixelImage, type SegmentBackend } from '@/engine/vision/types'
import {
  awakenable,
  detectShelfProducts,
  gridSeeds,
  reviewShelf,
  SHELF_MAX_PRODUCTS,
  tapSeeds,
  type ShelfDetection,
  type ShelfProduct,
  type ShelfProductReady,
  type ShelfProgress,
  type ShelfReviewAction,
  type ShelfSeed,
} from '@/engine/shelf'
import { useSfx } from '@/engine/audio'
import { useReducedMotion } from '@/state/session'
import { spirit } from '@/services/spirit'
import { db, newId, nowIso, putBlob } from '@/services/db'
import { useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { awakenInTurn, shelfRecords, type Awoken, type Named, type WakeState } from './awaken'
import { withBackgroundFilter } from './backgroundFilter'
import { composeDemoShelf } from './demoShelf'
import { COPY } from './copy'

export interface Shelf {
  pixels: PixelImage
  url: string
  width: number
  height: number
  isDemo: boolean
}

export type Phase =
  | { kind: 'empty' }
  | { kind: 'loading'; source: 'upload' | 'demo' }
  | { kind: 'load-error'; message: string }
  | { kind: 'marking' }
  | { kind: 'scanning'; seeds: ShelfSeed[]; progress: ShelfProgress | null; auto: boolean }
  | { kind: 'scan-error'; message: string; auto: boolean }
  | { kind: 'review' }
  | { kind: 'waking' }

export type Mark = { x: number; y: number }

/** taps closer than this are the same mark (the engine's tapSeeds default) */
const MIN_MARK_DISTANCE = 0.03

/** each product holds the stage at least this long, so the shelf visibly wakes one by one (not with reduced motion) */
const WAKE_BEAT_MS = 1300

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)
const aborted = (e: unknown, signal?: AbortSignal) => signal?.aborted || (e instanceof VisionError && e.code === 'aborted') || (e instanceof Error && e.name === 'AbortError')

/** Pixel half in the vision worker (input is cloned, never transferred), inline when no worker. */
async function runProcess(input: ProcessInput): Promise<ProcessResult> {
  if (typeof Worker !== 'undefined') {
    const w = await import('@/engine/vision/workerClient')
    return w.processInWorker(input)
  }
  return processMask(input)
}

/** Only the product-only identify crop leaves the device (docs/16 §7). A caller mistake falls back to the labelled local guess. */
async function nameProduct(p: ShelfProductReady, signal: AbortSignal): Promise<Named> {
  const jpeg = await encodeJpeg(p.identifyCrop, 0.85)
  const base64 = await blobToBase64(jpeg)
  try {
    const req = toIdentifyRequest({ identifyCrop: { base64, mimeType: 'image/jpeg', width: p.identifyCrop.width, height: p.identifyCrop.height, bytes: jpeg.size }, colors: p.colors })
    const res = await spirit.identify(req, { signal })
    return { data: res.data, mode: res.mode, fallbackReason: res.fallbackReason }
  } catch (e) {
    if (aborted(e, signal)) throw e
    const res = spirit.identifyManual({ colors: p.colors })
    return { data: res.data, mode: 'offline', fallbackReason: 'invalid_input' }
  }
}

export function useShelfSeance() {
  const play = useSfx()
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState<Phase>({ kind: 'empty' })
  const [shelf, setShelf] = useState<Shelf | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [detection, setDetection] = useState<ShelfDetection | null>(null)
  const [products, setProducts] = useState<ShelfProduct[]>([])
  const [cutouts, setCutouts] = useState<Record<string, string>>({})
  const [wake, setWake] = useState<Record<string, WakeState>>({})
  const [backend, setBackend] = useState<{ backend: SegmentBackend; fallbackReason?: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const shelfRef = useRef(shelf)
  shelfRef.current = shelf
  const productsRef = useRef(products)
  productsRef.current = products
  const cutoutsRef = useRef(cutouts)
  cutoutsRef.current = cutouts
  /** creatures already woken from this shelf (names + personalities), so the next one is not a clone */
  const seatedRef = useRef<Awoken[]>([])
  const scanAbort = useRef<AbortController | null>(null)
  const wakeAbort = useRef<AbortController | null>(null)
  const loadSeq = useRef(0)
  const bumped = useRef(false)

  const announce = useCallback((m: string) => setAnnouncement(m), [])

  useEffect(
    () => () => {
      scanAbort.current?.abort()
      wakeAbort.current?.abort()
      if (shelfRef.current) URL.revokeObjectURL(shelfRef.current.url)
      for (const u of Object.values(cutoutsRef.current)) URL.revokeObjectURL(u)
      releaseSegmenter()
    },
    [],
  )

  const clearDetection = useCallback(() => {
    for (const u of Object.values(cutoutsRef.current)) URL.revokeObjectURL(u)
    setCutouts({})
    setDetection(null)
    setProducts([])
    setWake({})
    seatedRef.current = []
    setNotice(null)
  }, [])

  /* ── the photo ── */
  const lay = useCallback(
    async (source: 'upload' | 'demo', read: () => Promise<PixelImage>) => {
      const seq = ++loadSeq.current
      scanAbort.current?.abort()
      setPhase({ kind: 'loading', source })
      // warm the model while the photo decodes (shared with Summon; never throws in 'auto')
      void acquireSegmenter('auto').then(
        (m) => setBackend({ backend: m.segmenter.backend, fallbackReason: m.fallbackReason }),
        () => {},
      )
      try {
        const pixels = await read()
        const url = URL.createObjectURL(await encodeJpeg(pixels, 0.9))
        if (seq !== loadSeq.current) return URL.revokeObjectURL(url)
        if (shelfRef.current) URL.revokeObjectURL(shelfRef.current.url)
        clearDetection()
        setMarks([])
        setShelf({ pixels, url, width: pixels.width, height: pixels.height, isDemo: source === 'demo' })
        setPhase({ kind: 'marking' })
        announce(COPY.marking.body)
      } catch (e) {
        if (seq !== loadSeq.current) return
        play('uiError')
        setPhase({ kind: 'load-error', message: errText(e, 'The photo could not be decoded.') })
      }
    },
    [announce, clearDetection, play],
  )

  const chooseFile = useCallback(
    (file: File) =>
      lay('upload', async () => {
        const img = await loadImageFile(file)
        img.bitmap.close()
        return img.pixels
      }),
    [lay],
  )
  const chooseDemo = useCallback(() => lay('demo', () => composeDemoShelf()), [lay])

  const reset = useCallback(() => {
    loadSeq.current++
    scanAbort.current?.abort()
    wakeAbort.current?.abort()
    if (shelfRef.current) URL.revokeObjectURL(shelfRef.current.url)
    setShelf(null)
    clearDetection()
    setMarks([])
    setPhase({ kind: 'empty' })
  }, [clearDetection])

  /* ── marks ── */
  const addMark = useCallback(
    (x: number, y: number) => {
      if (marks.length >= SHELF_MAX_PRODUCTS) return setNotice(COPY.marking.full)
      if (marks.some((m) => Math.hypot(m.x - x, m.y - y) < MIN_MARK_DISTANCE)) return setNotice(COPY.marking.tooClose)
      const next = [...marks, { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }]
      setMarks(next)
      setNotice(null)
      play('scanPing', { intensity: 0.5 })
      announce(COPY.marking.placed(next.length, x, y))
    },
    [announce, marks, play],
  )
  const removeMark = useCallback(
    (i: number) => {
      setMarks((m) => m.filter((_, k) => k !== i))
      setNotice(null)
      announce(COPY.marking.removed(i + 1))
    },
    [announce],
  )

  /* ── search ── */
  const search = useCallback(
    async (auto: boolean) => {
      const s = shelfRef.current
      if (!s || (!auto && marks.length === 0)) return
      scanAbort.current?.abort()
      const ac = new AbortController()
      scanAbort.current = ac
      clearDetection()
      setPhase({ kind: 'scanning', seeds: auto ? gridSeeds() : tapSeeds(marks), progress: null, auto })
      try {
        const m = await acquireSegmenter('auto')
        setBackend({ backend: m.segmenter.backend, fallbackReason: m.fallbackReason })
        const det = await detectShelfProducts(
          s.pixels,
          {
            mode: auto ? { kind: 'auto' } : { kind: 'taps', taps: marks },
            signal: ac.signal,
            onProgress: (p) => setPhase((ph) => (ph.kind === 'scanning' ? { ...ph, progress: p } : ph)),
          },
          { segmenter: auto ? withBackgroundFilter(m.segmenter) : m.segmenter, process: runProcess },
        )
        const urls: Record<string, string> = {}
        for (const p of det.products) if (p.status === 'ready') urls[p.id] = URL.createObjectURL(await encodePng(p.cutout))
        if (ac.signal.aborted) {
          for (const u of Object.values(urls)) URL.revokeObjectURL(u)
          return
        }
        setDetection(det)
        setProducts(det.products)
        setCutouts(urls)
        setPhase({ kind: 'review' })
        const ready = det.products.filter((p) => p.status === 'ready').length
        if (ready > 0) play('liftOff', { intensity: 0.5 })
        announce(ready === 0 ? COPY.silent.title : `${ready} found. ${COPY.review.body}`)
      } catch (e) {
        if (aborted(e, ac.signal)) {
          if (scanAbort.current === ac) setPhase({ kind: 'marking' })
          return
        }
        play('uiError')
        setPhase({ kind: 'scan-error', message: errText(e, 'The search stopped unexpectedly.'), auto })
      }
    },
    [announce, clearDetection, marks, play],
  )
  const cancelSearch = useCallback(() => scanAbort.current?.abort(), [])
  const markAgain = useCallback(() => {
    clearDetection()
    setPhase({ kind: 'marking' })
  }, [clearDetection])

  /* ── review ── */
  const review = useCallback((action: ShelfReviewAction) => {
    const out = reviewShelf(productsRef.current, action)
    if (out.refused) return setNotice(out.refused.message)
    setNotice(null)
    setProducts(out.products)
  }, [])
  const keepAll = useCallback(() => {
    let list = productsRef.current
    for (const p of list) if (p.status === 'ready' && p.review !== 'confirmed') list = reviewShelf(list, { type: 'confirm', id: p.id }).products
    setProducts(list)
  }, [])

  /* ── awaken, one at a time, left to right ── */
  const wakeOne = useCallback(async (id: string, set: (s: WakeState) => void, signal: AbortSignal): Promise<Awoken> => {
    const p = productsRef.current.find((x): x is ShelfProductReady => x.id === id && x.status === 'ready')
    if (!p) throw new Error('This product is no longer on the table.')
    const started = performance.now()
    set({ status: 'naming' })
    const named = await nameProduct(p, signal)
    set({ status: 'binding' })
    const blobIds: string[] = []
    let savedProduct: string | null = null
    try {
      const keep = async (b: Blob) => {
        const blobId = await putBlob(b)
        blobIds.push(blobId)
        return blobId
      }
      const cutout = await keep(await encodePng(p.cutout))
      const mask = await keep(await encodePng(maskToGrayRGBA(p.cutoutMask)))
      const { product, creature } = shelfRecords(p, named, {
        productId: newId('product'),
        creatureId: newId('creature'),
        now: nowIso(),
        cutout: { kind: 'blob', blobId: cutout },
        mask: { kind: 'blob', blobId: mask },
        isDemo: shelfRef.current?.isDemo ?? false,
      }, {
        names: seatedRef.current.map((a) => a.creature.name),
        personalities: seatedRef.current.map((a) => a.creature.personalityCardId),
      })
      await useCrypt.getState().upsertProduct(product)
      savedProduct = product.id
      await useCrypt.getState().upsertCreature(creature)
      const awoken: Awoken = { product, creature, mode: named.mode }
      seatedRef.current = [...seatedRef.current, awoken]
      // presentation only: the records are already saved; this holds the reveal so each wake is seen
      const rest = (reduced ? 0 : WAKE_BEAT_MS) - (performance.now() - started)
      if (rest > 0 && !signal.aborted) await new Promise((r) => window.setTimeout(r, rest))
      return awoken
    } catch (e) {
      if (savedProduct) await useCrypt.getState().removeProduct(savedProduct, { cascade: true }).catch(() => {})
      else await db.blobs.bulkDelete(blobIds).catch(() => {})
      throw e
    }
  }, [reduced])

  const awaken = useCallback(
    async (only?: string[]) => {
      const ids = only ?? awakenable(productsRef.current).map((p) => p.id)
      if (ids.length === 0) return
      wakeAbort.current?.abort()
      const ac = new AbortController()
      wakeAbort.current = ac
      setNotice(null)
      setPhase({ kind: 'waking' })
      setWake((w) => ({ ...w, ...Object.fromEntries(ids.map((id) => [id, { status: 'waiting' } as WakeState])) }))
      void useCrypt.getState().load()
      play('summonWhoosh', { intensity: 0.6 })
      const slot = (id: string) => (productsRef.current.find((p) => p.id === id)?.slot ?? 0) + 1
      const out = await awakenInTurn(
        ids,
        (id, set) => wakeOne(id, set, ac.signal),
        (id, s) => {
          if (ac.signal.aborted) return
          setWake((w) => ({ ...w, [id]: s }))
          if (s.status === 'awake') {
            play('eyeOpen')
            announce(COPY.wake.announceAwake(s.value.creature.name))
          } else if (s.status === 'failed') {
            play('uiError')
            announce(COPY.wake.announceFailed(slot(id)))
          }
        },
        ac.signal,
      )
      if (ac.signal.aborted) return
      const woke = Object.values(out).filter((s): s is Extract<WakeState, { status: 'awake' }> => s.status === 'awake')
      if (woke.length > 0) {
        if (!bumped.current) bumpPossession('summon', { creatureId: woke[0]!.value.creature.id })
        bumped.current = true
        play('successChime')
      }
    },
    [announce, play, wakeOne],
  )

  const awoken = useMemo(
    () =>
      products
        .map((p) => wake[p.id])
        .filter((s): s is Extract<WakeState, { status: 'awake' }> => s?.status === 'awake')
        .map((s) => s.value),
    [products, wake],
  )
  const waking = Object.values(wake).some((s) => s.status === 'waiting' || s.status === 'naming' || s.status === 'binding')

  return {
    phase,
    shelf,
    marks,
    detection,
    products,
    cutouts,
    wake,
    awoken,
    waking,
    backend,
    notice,
    announcement,
    chooseFile,
    chooseDemo,
    reset,
    addMark,
    removeMark,
    search,
    cancelSearch,
    markAgain,
    review,
    keepAll,
    awaken,
    dismissNotice: () => setNotice(null),
  }
}

export type ShelfSeanceApi = ReturnType<typeof useShelfSeance>
