/**
 * Loads the Whispers screen's data: live whispers from Dexie (+ router rows already merged there), the bundled
 * demo sample, and one WhisperReader per dataset. Real and demo rows are NEVER merged into one reader
 * (CLAUDE.md §3.5): the screen shows one dataset at a time.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { liveQuery } from 'dexie'
import type { Product, Whisper } from '@shared/schemas'
import { createWhisperReader, whisperFacts, type WhisperReader } from '@shared/whispers'
import { db } from '@/services/db'
import { useCrypt } from '@/state/crypt'
import type { Dataset } from './view'

export interface Source {
  dataset: Dataset
  rows: readonly Whisper[]
  total: number
  reader: WhisperReader
  /** products that have at least one question */
  productIds: string[]
}

export type WhispersData =
  | { status: 'loading'; step: number }
  | { status: 'error'; message: string; retry: () => void }
  | {
      status: 'ready'
      live: Source
      demo: Source
      products: Record<string, Product>
      /** set when IndexedDB could not be read (private mode, blocked storage): live is empty, demo still works */
      storageError: string | null
      /** true when exactly one brand exists and its facts were applied to LIVE answers coverage */
      brandApplied: boolean
      reread: () => Promise<void>
      retry: () => void
    }

const sameRows = (a: readonly Whisper[], b: readonly Whisper[]) =>
  a.length === b.length && a.every((w, i) => w.id === b[i].id && w.createdAt === b[i].createdAt && w.question === b[i].question && w.isDemo === b[i].isDemo)

const byCreated = (a: Whisper, b: Whisper) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1)

function dedupe(rows: readonly Whisper[]): Whisper[] {
  const seen = new Set<string>()
  const out: Whisper[] = []
  for (const w of rows) {
    if (seen.has(w.id)) continue
    seen.add(w.id)
    out.push(w)
  }
  return out
}

interface DemoBundle {
  whispers: Whisper[]
  products: Product[]
}

export function useWhispersData(): WhispersData {
  const [attempt, setAttempt] = useState(0)
  const [step, setStep] = useState(0)
  const [failure, setFailure] = useState<string | null>(null)
  const [rows, setRows] = useState<Whisper[]>([])
  const [brandFacts, setBrandFacts] = useState<Product['facts'] | null>(null)
  const [demo, setDemo] = useState<DemoBundle | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const cryptProducts = useCrypt((s) => s.products)

  const reread = useCallback(async () => {
    try {
      const [r, b] = await Promise.all([db.whispers.toArray(), db.brands.toArray()])
      r.sort(byCreated)
      setRows((prev) => (sameRows(prev, r) ? prev : r))
      // The engine takes one brand: apply it only when exactly one exists (never guess between several).
      const next = b.length === 1 ? b[0].facts : null
      setBrandFacts((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      setStorageError(null)
    } catch {
      setStorageError('storage')
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    let sub: { unsubscribe: () => void } | undefined
    setFailure(null)
    setStep(0)
    ;(async () => {
      try {
        // step 0: open the Crypt (the AppShell also does this; the call is idempotent once ready)
        await useCrypt.getState().load().catch(() => undefined)
        if (cancelled) return
        setStep(1)
        await reread()
        if (cancelled) return
        setStep(2)
        const [dw, dc] = await Promise.all([import('@/data/demoWhispers'), import('@/data/demoCrypt')])
        if (cancelled) return
        setDemo({ whispers: dw.DEMO_WHISPERS, products: dc.DEMO_PRODUCTS })
        try {
          sub = liveQuery(() => db.whispers.toArray()).subscribe({
            next: (r) => {
              r.sort(byCreated)
              setRows((prev) => (sameRows(prev, r) ? prev : r))
            },
            error: () => setStorageError('storage'),
          })
        } catch {
          setStorageError('storage')
        }
      } catch (e) {
        if (!cancelled) setFailure(e instanceof Error ? e.message : 'unknown')
      }
    })()
    return () => {
      cancelled = true
      sub?.unsubscribe()
    }
  }, [attempt, reread])

  // Raw IndexedDB writes from another tab (a shopper on this device) are not observed by liveQuery in every browser.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') void reread()
    }
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('focus', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [reread])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const liveRows = useMemo(() => rows.filter((w) => w.isDemo !== true), [rows])
  const demoRows = useMemo(() => (demo ? dedupe([...demo.whispers, ...rows.filter((w) => w.isDemo === true)]) : []), [demo, rows])

  const products = useMemo(() => {
    const base: Record<string, Product> = {}
    for (const p of demo?.products ?? []) base[p.id] = p
    return { ...base, ...cryptProducts }
  }, [demo, cryptProducts])

  const liveReader = useMemo(
    () => createWhisperReader(liveRows, whisperFacts(Object.values(products)), brandFacts ? { brand: { facts: brandFacts } } : {}),
    [liveRows, products, brandFacts],
  )
  // Demo answers are judged against the bundled demo facts only: a visitor's own brand must not rewrite the sample story.
  const demoReader = useMemo(() => createWhisperReader(demoRows, whisperFacts(demo?.products ?? [])), [demoRows, demo])

  return useMemo<WhispersData>(() => {
    if (failure) return { status: 'error', message: failure, retry }
    if (!demo) return { status: 'loading', step }
    return {
      status: 'ready',
      live: { dataset: 'live', rows: liveRows, total: liveReader.total, reader: liveReader, productIds: liveReader.productIds() },
      demo: { dataset: 'demo', rows: demoRows, total: demoReader.total, reader: demoReader, productIds: demoReader.productIds() },
      products,
      storageError,
      brandApplied: brandFacts !== null,
      reread,
      retry,
    }
  }, [failure, demo, step, liveRows, liveReader, demoRows, demoReader, products, storageError, brandFacts, reread, retry])
}

/** navigator.onLine as React state (offline note only; nothing here needs the network). */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify)
      window.addEventListener('offline', notify)
      return () => {
        window.removeEventListener('online', notify)
        window.removeEventListener('offline', notify)
      }
    },
    () => navigator.onLine,
    () => true,
  )
}
