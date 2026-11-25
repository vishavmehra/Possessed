/** Lab-only state for: pick a photo -> compile the tracking target -> store it -> prove it reloads. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImageRef } from '@shared/schemas'
import {
  compileTrackingTarget,
  loadTargetBuffer,
  saveTrackingTarget,
  type CompileProgress,
  type CompiledTarget,
  type TargetSourceKind,
} from '@/engine/ar'

export interface LabSource {
  name: string
  blob: Blob
  /** object URL for previews and for the creature plane */
  url: string
  kind: TargetSourceKind
  origin: 'demo' | 'upload'
}

export const DEMO_PHOTO_URL = '/assets/demo/sauce-boss.png'

export interface LabTarget {
  source: LabSource | null
  progress: CompileProgress | null
  result: CompiledTarget | null
  ref: ImageRef | null
  /** byte length read back from IndexedDB after saving, or null when not verified */
  reloadedBytes: number | null
  error: string | null
  busy: boolean
  mindUrl: string | null
  loadDemo: () => Promise<LabSource | null>
  loadFile: (file: File) => LabSource | null
  compile: (source?: LabSource) => Promise<void>
  cancel: () => void
}

export function useLabTarget(): LabTarget {
  const [source, setSource] = useState<LabSource | null>(null)
  const [progress, setProgress] = useState<CompileProgress | null>(null)
  const [result, setResult] = useState<CompiledTarget | null>(null)
  const [ref, setRef] = useState<ImageRef | null>(null)
  const [reloadedBytes, setReloadedBytes] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [mindUrl, setMindUrl] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const urls = useRef<string[]>([])
  const storedBlobId = useRef<string | null>(null)

  const track = (u: string) => {
    urls.current.push(u)
    return u
  }

  useEffect(
    () => () => {
      abortRef.current?.abort()
      urls.current.forEach((u) => URL.revokeObjectURL(u))
      urls.current = []
    },
    [],
  )

  const reset = () => {
    setResult(null)
    setRef(null)
    setReloadedBytes(null)
    setError(null)
    setProgress(null)
    setMindUrl(null)
  }

  const adopt = useCallback((blob: Blob, name: string, kind: TargetSourceKind, origin: LabSource['origin']): LabSource => {
    const s: LabSource = { name, blob, url: track(URL.createObjectURL(blob)), kind, origin }
    setSource(s)
    reset()
    return s
  }, [])

  const loadDemo = useCallback(async () => {
    try {
      const res = await fetch(DEMO_PHOTO_URL)
      if (!res.ok) throw new Error(`demo image ${res.status}`)
      // the demo asset is a transparent product cutout, so it is honestly labelled 'cutout' (and warns about it)
      return adopt(await res.blob(), 'sauce-boss.png (demo cutout)', 'cutout', 'demo')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the demo image.')
      return null
    }
  }, [adopt])

  const loadFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setError('Please choose an image file (JPEG, PNG or WebP).')
        return null
      }
      return adopt(file, file.name, 'upload', 'upload')
    },
    [adopt],
  )

  const compile = useCallback(
    async (explicit?: LabSource) => {
      const src = explicit ?? source
      if (!src || busy) return
      abortRef.current?.abort()
      const ctl = new AbortController()
      abortRef.current = ctl
      setBusy(true)
      setError(null)
      setResult(null)
      setRef(null)
      setReloadedBytes(null)
      setMindUrl(null)
      try {
        const compiled = await compileTrackingTarget(src.blob, { sourceKind: src.kind, signal: ctl.signal, onProgress: setProgress })
        const stored = await saveTrackingTarget(compiled)
        // housekeeping: the lab keeps only one stored target around
        const { db } = await import('@/services/db')
        if (storedBlobId.current) await db.blobs.delete(storedBlobId.current)
        storedBlobId.current = stored.kind === 'blob' ? stored.blobId : null
        const back = await loadTargetBuffer(stored)
        setResult(compiled)
        setRef(stored)
        setReloadedBytes(back.byteLength)
        setMindUrl(track(URL.createObjectURL(compiled.blob)))
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') setError('Compile cancelled.')
        else setError(e instanceof Error ? e.message : 'Compile failed.')
      } finally {
        setBusy(false)
      }
    },
    [source, busy],
  )

  const cancel = useCallback(() => abortRef.current?.abort(), [])

  return { source, progress, result, ref, reloadedBytes, error, busy, mindUrl, loadDemo, loadFile, compile, cancel }
}
