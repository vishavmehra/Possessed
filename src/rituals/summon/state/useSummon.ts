/**
 * Summon controller: the reducer (machine.ts) + every side effect (camera, vision pipeline, spirit identify,
 * Dexie save, sounds, announcements). Components only render state and call these actions.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  addTap,
  captureBurst,
  listCameras,
  loadCameraFrame,
  loadImageFile,
  MAX_PROMPTS,
  preloadSegmenter,
  releaseSegmenter,
  runSummonPipeline,
  toIdentifyRequest,
  undoTap,
  useCamera,
  VisionError,
  type LoadedImage,
  type Prompt,
  type SegmentBackend,
  type SummonStage,
} from '@/engine/vision'
import { encodeJpeg } from '@/engine/vision/browser'
import { useSfx, type SfxHandle } from '@/engine/audio'
import { spirit } from '@/services/spirit'
import { db, newId, nowIso, putBlob } from '@/services/db'
import { useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { toast } from '@/components/ui/Toaster'
import { applyIdentity, buildCreature, buildProduct, makeInside, type Draft } from '../lib/draft'
import { loadExampleScene, EXAMPLE_SLUG } from '../lib/exampleScene'
import { copy } from '../lib/copy'
import { canSave, initialState, reduce, unusableMask, type SourceKind } from './machine'
import { attachTrackingTarget, TRACKING_DELAY_MS } from '../lib/trackingTarget'

export type ModelState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; backend: SegmentBackend; fallbackReason?: string }

/** RitualLoader steps: frame 0, isolate 1, refine 2, extract + anchor 3 */
const STEP: Record<SummonStage, number> = { frame: 0, isolate: 1, refine: 2, extract: 3, anchor: 3 }

const errCode = (e: unknown) => (e instanceof VisionError ? e.code : 'unknown')
const errMessage = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)
const isAbort = (e: unknown, signal?: AbortSignal) =>
  signal?.aborted || (e instanceof VisionError && e.code === 'aborted') || (e instanceof Error && e.name === 'AbortError')

/** Data saver or a cellular link (Network Information API, Chromium only): do not pull the ~20 MB model on page load. */
function prefersSavingData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection
  return !!c && (c.saveData === true || c.type === 'cellular')
}

/**
 * Background packaging-target compile after a save (AR.md 1.3). Module level on purpose: the Summon screen unmounts
 * when it navigates to Possess, the compile carries on. `@/engine/ar/target` is imported lazily so MindAR stays out
 * of the Summon chunk. Haunt compiles on demand if this never finishes (ensureTrackingTarget only compiles when missing).
 */
function scheduleTrackingTarget(productId: string, name: string) {
  window.setTimeout(() => {
    void (async () => {
      const { ensureTrackingTarget } = await import('@/engine/ar/target')
      const out = await attachTrackingTarget(productId, {
        ensure: (p) => ensureTrackingTarget(p),
        getProduct: (id) => useCrypt.getState().products[id],
        upsert: (p) => useCrypt.getState().upsertProduct(p),
      })
      if (out.status === 'attached') toast.success(copy.trackingReady(name), { description: out.warnings[0] })
      else if (out.status === 'failed') toast.error(copy.trackingFailed, { description: copy.trackingFailedHint })
    })().catch(() => toast.error(copy.trackingFailed, { description: copy.trackingFailedHint }))
  }, TRACKING_DELAY_MS)
}

export function useSummon() {
  const [state, dispatch] = useReducer(reduce, initialState)
  const stateRef = useRef(state)
  stateRef.current = state

  const cam = useCamera()
  const play = useSfx()
  const navigate = useNavigate()
  const upsertProduct = useCrypt((s) => s.upsertProduct)
  const upsertCreature = useCrypt((s) => s.upsertCreature)
  const loadCrypt = useCrypt((s) => s.load)

  const [model, setModel] = useState<ModelState>({ status: 'idle' })
  const [burst, setBurst] = useState<{ n: number; total: number } | null>(null)
  const [reading, setReading] = useState(false)
  const [cameraCount, setCameraCount] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const bitmapRef = useRef<ImageBitmap | null>(null)
  const runSeq = useRef(0)
  const runAbort = useRef<AbortController | null>(null)
  const burstAbort = useRef<AbortController | null>(null)
  const identifyAbort = useRef<AbortController | null>(null)
  const humRef = useRef<SfxHandle | null>(null)
  const savingRef = useRef(false)
  const savedRef = useRef(false)
  const idsRef = useRef<{ source: number; product: string; creature: string } | null>(null)
  const modelStarted = useRef(false)

  const announce = useCallback((msg: string) => setAnnouncement(msg), [])

  useEffect(() => {
    void loadCrypt()
  }, [loadCrypt])

  /* ── model: warmed on mount (VISION.md section 1) so the first tap does not wait for the 20 MB download ── */
  const warm = useCallback(() => {
    if (modelStarted.current) return
    modelStarted.current = true
    setModel({ status: 'loading' })
    preloadSegmenter('auto').then(
      (m) => setModel({ status: 'ready', backend: m.backend, fallbackReason: m.fallbackReason }),
      () => setModel({ status: 'ready', backend: 'floodfill', fallbackReason: 'model unavailable' }),
    )
  }, [])

  const stopHum = useCallback(() => {
    humRef.current?.stop(800)
    humRef.current = null
  }, [])

  /* ── mount: warm the model (unless the browser asks to save data: then the first photo warms it). unmount: abort everything, free the model, close bitmaps ── */
  useEffect(() => {
    if (!prefersSavingData()) warm()
  }, [warm])
  useEffect(
    () => () => {
      runAbort.current?.abort()
      burstAbort.current?.abort()
      identifyAbort.current?.abort()
      humRef.current?.stop(200)
      bitmapRef.current?.close()
      bitmapRef.current = null
      modelStarted.current = false // StrictMode remount must re-acquire, which cancels the deferred release
      releaseSegmenter()
    },
    [],
  )

  /* ── sources ── */
  const adoptSource = useCallback(
    (img: LoadedImage, kind: SourceKind, name: string, bytes?: number) => {
      runAbort.current?.abort()
      identifyAbort.current?.abort()
      stopHum()
      const prev = bitmapRef.current
      bitmapRef.current = img.bitmap
      dispatch({ type: 'source-loaded', img, kind, name, bytes })
      prev?.close()
      warm()
      setNotice(null)
      announce(`Photo ready, ${img.width} by ${img.height} pixels. ${copy.reviewHint}`)
    },
    [announce, stopHum, warm],
  )

  const loadFile = useCallback(
    async (file: File, extraFiles = 0) => {
      setReading(true)
      try {
        const img = await loadImageFile(file)
        adoptSource(img, 'upload', file.name || 'Pasted image', file.size)
        if (extraFiles > 0) setNotice(copy.manyFiles)
      } catch (e) {
        play('uiError')
        dispatch({ type: 'error', where: 'upload', code: errCode(e), message: errMessage(e, 'That file could not be read.') })
      } finally {
        setReading(false)
      }
    },
    [adoptSource, play],
  )

  const loadExample = useCallback(
    async (slug = EXAMPLE_SLUG) => {
      setReading(true)
      try {
        adoptSource(await loadExampleScene(slug), 'example', 'Example specimen (demo)')
      } catch (e) {
        dispatch({ type: 'error', where: 'upload', code: 'example', message: errMessage(e, 'The example could not be loaded.') })
      } finally {
        setReading(false)
      }
    },
    [adoptSource],
  )

  const clearSource = useCallback(() => {
    runAbort.current?.abort()
    identifyAbort.current?.abort()
    stopHum()
    dispatch({ type: 'source-cleared' })
    bitmapRef.current?.close()
    bitmapRef.current = null
    announce('Photo removed.')
  }, [announce, stopHum])

  /* ── camera ── */
  const openCamera = useCallback(() => {
    dispatch({ type: 'camera-open' })
    play('summonWhoosh')
    warm()
    void cam.start()
  }, [cam, play, warm])

  const closeCamera = useCallback(() => {
    burstAbort.current?.abort()
    cam.stop()
    dispatch({ type: 'camera-close' })
  }, [cam])

  const granted = cam.state.status === 'granted'
  const [videoReady, setVideoReady] = useState(false)
  useEffect(() => {
    const v = cam.videoRef.current
    if (!granted || !v) return setVideoReady(false)
    const check = () => setVideoReady(v.readyState >= 2 && v.videoWidth > 0)
    check()
    v.addEventListener('loadeddata', check)
    v.addEventListener('playing', check)
    return () => {
      v.removeEventListener('loadeddata', check)
      v.removeEventListener('playing', check)
    }
  }, [granted, cam.videoRef])

  useEffect(() => {
    if (!granted) return
    let alive = true
    listCameras().then((l) => alive && setCameraCount(l.length), () => {})
    const onHide = () => {
      if (document.hidden) {
        burstAbort.current?.abort()
        cam.stop()
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [granted, cam])

  const capture = useCallback(async () => {
    const video = cam.videoRef.current
    if (!video || burstAbort.current) return
    const ac = new AbortController()
    burstAbort.current = ac
    setBurst({ n: 0, total: 30 })
    try {
      const b = await captureBurst(video, { signal: ac.signal, onProgress: (n, total) => setBurst({ n, total }) })
      play('scanPing')
      const img = await loadCameraFrame(b.bitmap)
      cam.stop()
      adoptSource(img, 'camera', 'Camera capture')
    } catch (e) {
      if (!isAbort(e, ac.signal)) {
        play('uiError')
        dispatch({ type: 'error', where: 'camera', code: errCode(e), message: errMessage(e, 'The capture failed. Try again.') })
      }
    } finally {
      burstAbort.current = null
      setBurst(null)
    }
  }, [adoptSource, cam, play])

  /* ── isolation pipeline ── */
  const run = useCallback(
    async (prompts: Prompt[]) => {
      const src = stateRef.current.source
      if (!src || !prompts.some((p) => p.kind === 'add')) return
      runAbort.current?.abort()
      const ac = new AbortController()
      runAbort.current = ac
      const id = ++runSeq.current
      dispatch({ type: 'run-start', runId: id, prompts })
      if (!humRef.current) humRef.current = play('ritualHum', { intensity: 0.3 })
      let pitch = 1
      try {
        const r = await runSummonPipeline(src.img.pixels, prompts, { backend: 'auto', signal: ac.signal }, (p) => {
          if (id !== runSeq.current) return
          if (p.status === 'start') dispatch({ type: 'run-progress', runId: id, step: STEP[p.stage], detail: p.detail })
          else {
            play('scanPing', { pitch })
            pitch *= 1.12
            humRef.current?.setIntensity(0.3 + 0.7 * p.progress)
          }
        })
        if (id !== runSeq.current) return
        dispatch({ type: 'run-done', runId: id, result: r })
        setModel({ status: 'ready', backend: r.backend, fallbackReason: r.fallbackReason })
        const bad = unusableMask(r)
        if (bad) {
          play('uiError')
          announce(`${copy.isolateFailed} ${bad.message}`)
          return
        }
        announce(copy.isolated(Math.round(r.areaFraction * 100)) + (r.fallbackReason ? ' Colour-based isolation was used.' : ''))
      } catch (e) {
        if (isAbort(e, ac.signal) || id !== runSeq.current) return
        play('uiError')
        dispatch({ type: 'run-failed', runId: id, code: errCode(e), message: errMessage(e, copy.isolateFailed) })
        announce(`${copy.isolateFailed} ${errMessage(e, '')}`)
      } finally {
        if (id === runSeq.current) stopHum()
      }
    },
    [announce, play, stopHum],
  )

  const tap = useCallback(
    (x: number, y: number) => {
      const s = stateRef.current
      if (!s.source || !['select', 'refine', 'isolating'].includes(s.phase)) return
      if (s.prompts.length >= MAX_PROMPTS) return announce(copy.maxPrompts)
      void run(addTap(s.prompts, x, y, s.tapMode))
    },
    [announce, run],
  )

  const reset = useCallback(() => {
    runAbort.current?.abort()
    runSeq.current++
    stopHum()
    dispatch({ type: 'prompts-reset' })
    announce('Selection cleared. Tap the product to start again.')
  }, [announce, stopHum])

  const undo = useCallback(() => {
    const next = undoTap(stateRef.current.prompts)
    if (next.length) void run(next)
    else reset()
  }, [reset, run])

  /* ── identify: once per photo, after the user accepts the isolation ── */
  const identify = useCallback(
    async (hint?: string) => {
      const s = stateRef.current
      if (!s.result || !s.source) return
      identifyAbort.current?.abort()
      const ac = new AbortController()
      identifyAbort.current = ac
      dispatch({ type: 'identify-start' })
      try {
        const res = await spirit.identify(toIdentifyRequest(s.result, { hint }), { signal: ac.signal })
        if (ac.signal.aborted) return
        dispatch({ type: 'draft', update: (d) => applyIdentity(d, res.data, res.mode, res.fallbackReason) })
        dispatch({ type: 'identify-done', retryAfterSec: res.retryAfterSec })
        announce(res.mode === 'offline' ? `${copy.spiritOffline}. ${copy.offlineNote}` : `The spirit named it: ${res.data.productName ?? res.data.category}.`)
      } catch (e) {
        if (isAbort(e, ac.signal)) return
        // only a caller mistake throws (SPIRIT.md): fall back to the labelled local guess, never a silent gap
        const res = spirit.identifyManual({ colors: s.result.colors })
        dispatch({ type: 'draft', update: (d) => applyIdentity(d, res.data, 'offline', 'invalid_input', true) })
        dispatch({ type: 'identify-done' })
      }
    },
    [announce],
  )

  const identifyManual = useCallback(
    (hint: string) => {
      const d = stateRef.current.draft
      if (!d) return
      const res = spirit.identifyManual({ hint, colors: d.colors, category: d.fields.category.origin === 'yours' ? d.fields.category.value : undefined })
      dispatch({ type: 'draft', update: (x) => applyIdentity(x, res.data, 'offline', 'manual', true) })
      announce(`Guessed from your words: ${res.data.category}.`)
    },
    [announce],
  )

  const accept = useCallback(() => {
    const s = stateRef.current
    if (s.phase !== 'refine' || !s.result || !s.source) return
    dispatch({ type: 'accept' })
    play('summonWhoosh', { intensity: 0.6 })
    announce(copy.lifting)
    if (idsRef.current?.source !== s.source.id) idsRef.current = { source: s.source.id, product: newId('product'), creature: newId('creature') }
    // one task later, so the crop encode never delays the first frame of the lift-off
    if (s.identify.forSource !== s.source.id) window.setTimeout(() => void identify(), 0)
  }, [announce, identify, play])

  const liftDone = useCallback(() => dispatch({ type: 'lift-done' }), [])
  const backToRefine = useCallback(() => dispatch({ type: 'back-to-refine' }), [])
  const setTapMode = useCallback((mode: Prompt['kind']) => dispatch({ type: 'tap-mode', mode }), [])
  const editDraft = useCallback((update: (d: Draft) => Draft) => dispatch({ type: 'draft', update }), [])
  const dismissError = useCallback(() => dispatch({ type: 'error-dismiss' }), [])
  const usePhoto = useCallback(() => {
    dispatch({ type: 'use-photo' })
    announce(copy.selectHint)
  }, [announce])

  /* ── save: blobs -> product -> creature -> navigate (double press saves once) ── */
  const save = useCallback(async () => {
    const s = stateRef.current
    if (savingRef.current || !canSave(s) || !s.result || !s.draft || !s.source || !idsRef.current) return
    savingRef.current = true
    dispatch({ type: 'save-start' })
    const blobIds: string[] = []
    const keep = async (b: Blob) => {
      const id = await putBlob(b)
      blobIds.push(id)
      return id
    }
    try {
      const r = s.result
      const now = nowIso()
      const isDemo = s.source.kind === 'example'
      const cutout = await keep(r.cutoutBlob)
      const mask = await keep(r.maskBlob)
      const original = s.draft.keepOriginal ? await keep(await encodeJpeg(s.source.img.pixels, 0.9)) : undefined
      const product = buildProduct(s.draft, {
        id: idsRef.current.product,
        now,
        cutout: { kind: 'blob', blobId: cutout },
        mask: { kind: 'blob', blobId: mask },
        original: original ? { kind: 'blob', blobId: original } : undefined,
        size: r.size,
        isDemo,
      })
      const creature = buildCreature(s.draft, { id: idsRef.current.creature, productId: product.id, now, accent: r.accent, isDemo })
      await upsertProduct(product)
      await upsertCreature(creature)
      savedRef.current = true
      bumpPossession('summon', { creatureId: creature.id }) // the Judge's Path carries the new creature to Possess
      play('successChime')
      toast.success(copy.saved(creature.name))
      scheduleTrackingTarget(product.id, creature.name)
      navigate(`/possess/${creature.id}`, { viewTransition: true })
    } catch (e) {
      await db.blobs.bulkDelete(blobIds).catch(() => {})
      play('uiError')
      dispatch({ type: 'save-failed', message: errMessage(e, 'The browser refused to store it.') })
    } finally {
      savingRef.current = false
    }
  }, [navigate, play, upsertCreature, upsertProduct])

  /* ── paste an image anywhere on the page ── */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      void loadFile(files[0]!, files.length - 1)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [loadFile])

  const inside = useMemo(() => (state.result ? makeInside(state.result.workingMask, state.result.cutoutBox) : null), [state.result])

  return {
    state,
    cam,
    model,
    burst,
    reading,
    videoReady,
    cameraCount,
    notice,
    announcement,
    inside,
    savedRef,
    actions: {
      openCamera,
      closeCamera,
      capture,
      flipCamera: cam.flip,
      retryCamera: () => void cam.start(),
      loadFile,
      loadExample,
      clearSource,
      usePhoto,
      tap,
      undo,
      reset,
      setTapMode,
      accept,
      liftDone,
      backToRefine,
      identify,
      identifyManual,
      editDraft,
      save,
      dismissError,
      announce,
      dismissNotice: () => setNotice(null),
    },
  }
}

export type SummonController = ReturnType<typeof useSummon>
