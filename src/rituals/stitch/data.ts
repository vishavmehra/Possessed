/**
 * Stitch data hooks: the shelf (Crypt -> Specimen[]), decoded cutouts (with a "missing" verdict), the run
 * controller (runFusion -> persistFusion -> bookkeeping) and the ?a= ?b= URL mirror.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { BrandProfile, ImageRef, Product } from '@shared/schemas'
import { useCrypt } from '@/state/crypt'
import { loadImage } from '@/services/images'
import { db } from '@/services/db'
import { FusionRunError, runFusion, type FusionResult, type FusionSide } from '@/engine/fusion/runFusion'
import { persistFusion } from '@/engine/fusion/persist'
import { kindOf, spiritBadge, stepAfter, type FailCode, type Phase, type SourceStatus, type Specimen } from './model'

/* ───────────── shelf ───────────── */

export function useSpecimens() {
  const ready = useCrypt((s) => s.ready)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const [error, setError] = useState(false)
  const load = useCallback(() => {
    setError(false)
    useCrypt
      .getState()
      .load()
      .catch(() => setError(true))
  }, [])
  useEffect(load, [load])
  const list = useMemo<Specimen[]>(
    () =>
      creatures
        .filter((c) => products[c.productId])
        .map((c) => ({ creature: c, product: products[c.productId] as Product, kind: kindOf(c) }))
        .sort((x, y) => (x.creature.createdAt < y.creature.createdAt ? 1 : x.creature.createdAt > y.creature.createdAt ? -1 : 0)),
    [creatures, products],
  )
  return { ready, error, list, retry: load }
}

/* ───────────── decoded cutouts ───────────── */

const refKey = (r: ImageRef) => (r.kind === 'url' ? `u:${r.url}` : `b:${r.blobId}`)
const decoded = new Map<string, Promise<HTMLImageElement>>()

/** a decode slower than this is retried once through the plain onload path (img.decode() can stall on a busy page) */
export const SLOW_DECODE_MS = 8000
/** hard ceiling for the retry: after it the cutout is reported missing (retryable), never "Checking" forever */
export const GIVE_UP_MS = 20000

export class MissingCutout extends Error {}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e: unknown) => (clearTimeout(t), reject(e)),
    )
  })
}

async function loadViaOnload(ref: ImageRef): Promise<HTMLImageElement> {
  let src: string
  if (ref.kind === 'url') src = ref.url
  else {
    const rec = await db.blobs.get(ref.blobId)
    if (!rec) throw new MissingCutout(ref.blobId)
    src = URL.createObjectURL(rec.blob)
  }
  const img = new Image()
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new MissingCutout(src))
    img.src = src
  })
  if (!img.naturalWidth) throw new MissingCutout(src)
  return img
}

async function decodeOnce(ref: ImageRef): Promise<HTMLImageElement> {
  try {
    return await withTimeout(loadImage(ref), SLOW_DECODE_MS)
  } catch {
    // slow or failed decode: one more attempt the old way (a truly missing file fails here too)
    return withTimeout(loadViaOnload(ref), GIVE_UP_MS - SLOW_DECODE_MS)
  }
}

function decode(ref: ImageRef) {
  const k = refKey(ref)
  let p = decoded.get(k)
  if (!p) {
    p = decodeOnce(ref)
    decoded.set(k, p)
    // a failed decode is not cached: "Try again" really re-reads the file
    p.catch(() => decoded.delete(k))
  }
  return p
}

export interface Source {
  status: SourceStatus
  image?: HTMLImageElement
}

/** productId -> decoded cutout. `recheck` forgets the missing verdicts (retry after a failure). */
export function useSources(products: Product[]) {
  const [map, setMap] = useState<Record<string, Source>>({})
  const [epoch, setEpoch] = useState(0)
  const keyOf = useRef<Record<string, string>>({})
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    for (const p of products) {
      const k = refKey(p.cutout)
      if (keyOf.current[p.id] === k) continue
      keyOf.current[p.id] = k
      const settle = (s: Source) => mounted.current && keyOf.current[p.id] === k && setMap((m) => ({ ...m, [p.id]: s }))
      setMap((m) => ({ ...m, [p.id]: { status: 'checking' } }))
      decode(p.cutout).then(
        (image) => settle({ status: 'ready', image }),
        () => settle({ status: 'missing' }),
      )
    }
  }, [products, epoch])
  /** re-read every cutout (after a failure: a file that came back is picked up) */
  const recheck = useCallback(() => {
    keyOf.current = {}
    setEpoch((e) => e + 1)
  }, [])
  return { sources: map, recheck }
}

/* ───────────── run ───────────── */

async function brandFor(a: Product, b: Product): Promise<BrandProfile | undefined> {
  const id = a.brandId ?? b.brandId
  if (!id) return undefined
  return (await db.brands.get(id).catch(() => undefined)) ?? undefined
}

export interface RunHooks {
  /** the lever was pulled (start the cinematic) */
  onBegin: () => void
  /** runFusion resolved: the scene can mount the fused body */
  onResult: (r: FusionResult) => void
  /** persisted: the cinematic may pass the burst gate */
  onSaved: (r: FusionResult) => void
  /** cancelled or failed: put the table back */
  onRecover: () => void
}

export function useFusionRun(hooks: RunHooks) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [result, setResult] = useState<FusionResult | null>(null)
  const [saved, setSaved] = useState(false)
  /** which spirit wrote the concept (from the real 'concept' progress event), shown while the run is in progress */
  const [spiritLabel, setSpiritLabel] = useState<string | null>(null)
  const ctrl = useRef<AbortController | null>(null)
  const committing = useRef(false)
  const h = useRef(hooks)
  h.current = hooks

  useEffect(() => () => ctrl.current?.abort(), [])

  const start = useCallback(async (a: FusionSide, b: FusionSide) => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setResult(null)
    setSaved(false)
    setSpiritLabel(null)
    setPhase({ kind: 'fusing', step: 0 })
    committing.current = false
    h.current.onBegin()
    let stage: 'run' | 'save' = 'run'
    try {
      const brand = await brandFor(a.product, b.product)
      const r = await runFusion(
        a,
        b,
        {
          brand,
          onProgress: (e) => {
            if (c.signal.aborted) return
            if (e.stage === 'concept') setSpiritLabel(spiritBadge(e.spirit).label)
            setPhase({ kind: 'fusing', step: stepAfter(e) })
          },
        },
        c.signal,
      )
      if (c.signal.aborted) throw new FusionRunError('cancelled', ['cancelled'])
      setResult(r)
      h.current.onResult(r)
      stage = 'save'
      committing.current = true
      setPhase({ kind: 'fusing', step: 3 })
      // past this point the run is no longer cancellable: persist rolls itself back on failure
      // persistFusion writes the creature through useCrypt.upsertCreature, which raises the store-owned
      // createdCreatureCount (selectCreatedCreatureCount): no private counter on this screen
      await persistFusion(r)
      setSaved(true)
      setPhase({ kind: 'fusing', step: 4 })
      h.current.onSaved(r)
    } catch (e) {
      if (ctrl.current !== c) return
      setResult(null)
      h.current.onRecover()
      if (e instanceof FusionRunError && e.code === 'cancelled') {
        setPhase({ kind: 'idle' })
        return 'cancelled' as const
      }
      const code: FailCode = stage === 'save' ? 'persist_failed' : e instanceof FusionRunError ? (e.code as FailCode) : 'compose_failed'
      setPhase({ kind: 'failed', code, reasons: e instanceof FusionRunError ? e.reasons : [e instanceof Error ? e.message : String(e)] })
      return 'failed' as const
    }
    return 'saved' as const
  }, [])

  /** before the save only */
  const cancel = useCallback(() => {
    if (!committing.current) ctrl.current?.abort()
  }, [])

  const reveal = useCallback(() => setPhase((p) => (p.kind === 'fusing' ? { kind: 'revealed' } : p)), [])
  const reset = useCallback(() => {
    ctrl.current?.abort()
    ctrl.current = null
    setResult(null)
    setSaved(false)
    setPhase({ kind: 'idle' })
  }, [])

  return { phase, result, saved, spiritLabel, start, cancel, reveal, reset, setResult }
}

/* ───────────── ?a= ?b= ───────────── */

export function useSlotParams() {
  const [params, setParams] = useSearchParams()
  const initial = useRef({ a: params.get('a'), b: params.get('b') })
  const write = useCallback(
    (a: string | null, b: string | null) => {
      setParams(
        (p) => {
          const n = new URLSearchParams(p)
          for (const [k, v] of [['a', a], ['b', b]] as const) {
            if (v) n.set(k, v)
            else n.delete(k)
          }
          return n
        },
        { replace: true },
      )
    },
    [setParams],
  )
  return { initial: initial.current, write }
}
