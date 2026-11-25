import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  SUMMON_STAGES,
  addTap,
  assessFrame,
  computeFaceAnchor,
  createMask,
  captureBurst,
  loadCameraFrame,
  loadImageFile,
  maskOverlay,
  QUALITY_HINTS,
  preloadSegmenter,
  releaseSegmenter,
  resetTaps,
  runSummonPipeline,
  toIdentifyRequest,
  undoTap,
  useCamera,
  VisionError,
  type BinaryMask,
  type LoadedImage,
  type Prompt,
  type SummonProgress,
  type SummonResult,
  type SummonStage,
} from '@/engine/vision'
import { ctx2d, makeCanvas } from '@/engine/vision/browser'
import { spirit, type SpiritResult } from '@/services/spirit'
import type { ProductIdentity } from '@shared/schemas'
import { iou, makeBottleScene } from '@/engine/vision/synthetic'

/** Demo products from public/assets/demo (RGBA art). The lab composites them onto a backdrop and knows the truth. */
const DEMO_PRODUCTS = [
  'sauce-boss', 'zap-can', 'grandpa-mug', 'gravehopper-sneaker', 'maison-spectre', 'dhamaka-cooker',
  'telebrick-phone', 'moonwell-pot', 'dimly-lamp', 'gloomies-snack', 'captain-grudge', 'stuckup-memo',
] as const

interface LabSource extends LoadedImage {
  name: string
  /** ground-truth silhouette when the source is a composited demo / synthetic scene */
  truth?: BinaryMask
}

/** Demo art on a noisy dusk wall + table with a soft shadow, so segmentation has a real background to remove. */
async function demoOnBackground(name: string): Promise<{ img: LoadedImage; truth: BinaryMask; tap: Prompt }> {
  const res = await fetch(`${import.meta.env.BASE_URL}assets/demo/${name}.png`)
  if (!res.ok) throw new Error(`Could not load demo product "${name}" (HTTP ${res.status}).`)
  const art = await createImageBitmap(await res.blob())
  const W = 1024
  const H = 768
  const k = Math.min((H * 0.7) / art.height, (W * 0.62) / art.width)
  const w = art.width * k
  const h = art.height * k
  const x = (W - w) / 2
  const y = H * 0.08 + (H * 0.84 - h) / 2

  const bg = makeCanvas(W, H)
  const c = ctx2d(bg)
  const wall = c.createLinearGradient(0, 0, 0, H * 0.72)
  wall.addColorStop(0, '#7b8396')
  wall.addColorStop(1, '#5d6579')
  c.fillStyle = wall
  c.fillRect(0, 0, W, H)
  const table = c.createLinearGradient(0, H * 0.72, 0, H)
  table.addColorStop(0, '#6b5646')
  table.addColorStop(1, '#4a3a2f')
  c.fillStyle = table
  c.fillRect(0, H * 0.72, W, H * 0.28)
  const px = c.getImageData(0, 0, W, H)
  let seed = 12345
  for (let i = 0; i < px.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const n = ((seed >>> 24) / 255 - 0.5) * 10
    px.data[i] += n
    px.data[i + 1] += n
    px.data[i + 2] += n
  }
  c.putImageData(px, 0, 0)
  const shadow = c.createRadialGradient(W / 2, y + h, 4, W / 2, y + h, w * 0.6)
  shadow.addColorStop(0, 'rgba(0,0,0,0.45)')
  shadow.addColorStop(1, 'rgba(0,0,0,0)')
  c.save()
  c.translate(0, y + h)
  c.scale(1, 0.18)
  c.translate(0, -(y + h))
  c.fillStyle = shadow
  c.fillRect(0, 0, W, H * 6)
  c.restore()
  c.drawImage(art, x, y, w, h)
  const photo = c.getImageData(0, 0, W, H)

  const truthCanvas = makeCanvas(W, H)
  const tc = ctx2d(truthCanvas)
  tc.drawImage(art, x, y, w, h)
  const alpha = tc.getImageData(0, 0, W, H)
  const truth = createMask(W, H)
  for (let i = 0; i < truth.data.length; i++) if (alpha.data[i * 4 + 3] > 127) truth.data[i] = 255
  art.close()

  const a = computeFaceAnchor(truth)
  const bitmap = await createImageBitmap(photo)
  return {
    img: { bitmap, pixels: { data: photo.data, width: W, height: H }, width: W, height: H, originalWidth: W, originalHeight: H, source: 'upload' },
    truth,
    tap: { x: a?.x ?? 0.5, y: a?.y ?? 0.5, kind: 'add' },
  }
}

type Backend = 'auto' | 'mediapipe' | 'floodfill'

const card = 'rounded-[20px] border-[3px] border-bone bg-crypt p-4 shadow-[6px_6px_0_0_#000]'
const label = 'font-mono text-[11px] uppercase tracking-[0.2em] text-bone/60'
const btn =
  'rounded-full border-[3px] border-bone px-4 py-1.5 font-mono text-xs uppercase tracking-wider max-md:min-h-11 transition-transform active:translate-y-px disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ecto'
const btnPrimary = `${btn} bg-ecto text-void shadow-[3px_3px_0_0_#000]`
const btnGhost = `${btn} bg-void text-bone hover:bg-bone/10`
const checker =
  'bg-[length:20px_20px] bg-[linear-gradient(45deg,#2a2634_25%,transparent_25%,transparent_75%,#2a2634_75%),linear-gradient(45deg,#2a2634_25%,#1b1824_25%,#1b1824_75%,#2a2634_75%)] bg-[position:0_0,10px_10px]'

async function syntheticScene(): Promise<{ img: LoadedImage; truth: BinaryMask; tap: Prompt }> {
  const s = makeBottleScene(480, 640)
  const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(s.image.data), s.image.width, s.image.height))
  return {
    img: { bitmap, pixels: s.image, width: 480, height: 640, originalWidth: 480, originalHeight: 640, source: 'upload' },
    truth: s.truth,
    tap: { ...s.tap, kind: 'add' },
  }
}

export default function VisionLabPage() {
  const [source, setSource] = useState<LabSource | null>(null)
  const [prompts, setPrompts] = useState<Prompt[]>([])
  const [tapMode, setTapMode] = useState<'add' | 'remove'>('add')
  const [backend, setBackend] = useState<Backend>('auto')
  const [showMask, setShowMask] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SummonResult | null>(null)
  const [progress, setProgress] = useState<SummonProgress[]>([])
  const [urls, setUrls] = useState<{ cutout: string; mask: string } | null>(null)
  const [burstInfo, setBurstInfo] = useState<string | null>(null)
  const [identity, setIdentity] = useState<{ busy: boolean; res?: SpiritResult<ProductIdentity>; error?: string }>({ busy: false })
  const [model, setModel] = useState<{ state: 'loading' | 'ready' | 'failed'; text: string }>({ state: 'loading', text: 'loading model...' })
  const [modelTry, setModelTry] = useState(0)

  const baseRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const runId = useRef(0)
  const bitmapRef = useRef<ImageBitmap | null>(null)
  const cam = useCamera()

  /* ── pipeline ── */
  const run = useCallback(
    async (src: LoadedImage, ps: Prompt[], be: Backend) => {
      if (!ps.some((p) => p.kind === 'add')) return
      const id = ++runId.current
      setBusy(true)
      setError(null)
      setProgress([])
      try {
        const r = await runSummonPipeline(src.pixels, ps, { backend: be }, (p) => id === runId.current && setProgress((prev) => [...prev, p]))
        if (id !== runId.current) return
        setResult(r)
      } catch (e) {
        if (id !== runId.current) return
        setResult(null)
        setError(e instanceof VisionError || e instanceof Error ? e.message : 'Segmentation failed.')
      } finally {
        if (id === runId.current) setBusy(false)
      }
    },
    [],
  )

  const loadSource = useCallback((img: LoadedImage, name: string, initial?: Prompt[], truth?: BinaryMask) => {
    runId.current++
    bitmapRef.current?.close() // the previous capture is replaced, free its GPU/CPU copy
    bitmapRef.current = img.bitmap
    setIdentity({ busy: false })
    setSource({ ...img, name, truth })
    setPrompts(initial ?? [])
    setResult(null)
    setProgress([])
    setError(null)
    setBusy(false)
  }, [])

  /* ── draw source + overlay ── */
  useEffect(() => {
    const c = baseRef.current
    if (!c || !source) return
    c.width = source.width
    c.height = source.height
    c.getContext('2d')?.drawImage(source.bitmap, 0, 0)
  }, [source])

  useEffect(() => {
    const c = overlayRef.current
    if (!c || !source) return
    c.width = source.width
    c.height = source.height
    const ctx = c.getContext('2d')
    ctx?.clearRect(0, 0, c.width, c.height)
    if (!ctx || !result || !showMask) return
    const o = maskOverlay(result.workingMask, [139, 92, 246, 150])
    ctx.putImageData(new ImageData(new Uint8ClampedArray(o.data), o.width, o.height), 0, 0)
  }, [result, showMask, source])

  /* ── blob URLs ── */
  useEffect(() => {
    if (!result) return setUrls(null)
    const u = { cutout: URL.createObjectURL(result.cutoutBlob), mask: URL.createObjectURL(result.maskBlob) }
    setUrls(u)
    return () => {
      URL.revokeObjectURL(u.cutout)
      URL.revokeObjectURL(u.mask)
    }
  }, [result])

  useEffect(
    () => () => {
      releaseSegmenter()
      bitmapRef.current?.close()
    },
    [],
  )

  /* warm the model while the user picks a photo (what the Summon screen should do on mount) */
  useEffect(() => {
    if (backend === 'floodfill') return setModel({ state: 'ready', text: 'colour fallback (no model needed)' })
    let alive = true
    setModel({ state: 'loading', text: 'loading model...' })
    preloadSegmenter(backend)
      .then((m) => alive && setModel({ state: 'ready', text: m.fallbackReason ? `fallback: ${m.fallbackReason}` : `${m.backend} ready` }))
      .catch((e: Error) => alive && setModel({ state: 'failed', text: e.message }))
    return () => {
      alive = false
    }
  }, [backend, modelTry])

  /* ── scenes: synthetic bottle or a demo product on a backdrop; both know their ground truth ── */
  const openScene = useCallback(
    async (which: string, be: Backend, tapOverride?: Prompt | null) => {
      try {
        const sc = which === 'synthetic' ? await syntheticScene() : await demoOnBackground(which)
        const t = tapOverride === undefined ? sc.tap : tapOverride
        const ps: Prompt[] = t ? [t] : []
        loadSource(sc.img, which === 'synthetic' ? 'synthetic bottle (not a photo)' : `demo ${which} on a backdrop`, ps, sc.truth)
        if (ps.length) void run(sc.img, ps, be)
      } catch (e) {
        setError((e as Error).message)
      }
    },
    [loadSource, run],
  )

  /* deep link for screenshots: ?demo=1 | ?demo=sauce-boss  &tap=0.5,0.62|none  &backend=floodfill|mediapipe|auto */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const d = q.get('demo')
    if (!d) return
    const be = (q.get('backend') as Backend | null) ?? 'auto'
    setBackend(be)
    const t = q.get('tap')
    const override = t === 'none' ? null : t ? (() => { const [x, y] = t.split(',').map(Number); return { x, y, kind: 'add' as const } })() : undefined
    void openScene(d === '1' ? 'synthetic' : d, be, override)
  }, [openScene])

  /* ── actions ── */
  const tap = (x: number, y: number) => {
    if (!source) return
    const next = addTap(prompts, x, y, tapMode)
    setPrompts(next)
    void run(source, next, backend)
  }

  const clearResult = () => {
    runId.current++
    setResult(null)
    setBusy(false)
    setIdentity({ busy: false })
  }

  const undo = () => {
    if (!source) return
    const next = undoTap(prompts)
    setPrompts(next)
    if (next.length) void run(source, next, backend)
    else clearResult()
  }

  const identify = async () => {
    if (!result) return
    setIdentity({ busy: true })
    try {
      const res = await spirit.identify(toIdentifyRequest(result))
      setIdentity({ busy: false, res })
    } catch (e) {
      setIdentity({ busy: false, error: (e as Error).message })
    }
  }

  const onCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    tap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
  }

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      loadSource(await loadImageFile(f), f.name)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const capture = async () => {
    if (!cam.videoRef.current) return
    setBusy(true)
    setBurstInfo('sampling 30 frames...')
    try {
      const b = await captureBurst(cam.videoRef.current, { onProgress: (n, t, best) => setBurstInfo(`frame ${n}/${t} · best ${best.toFixed(0)}`) })
      setBurstInfo(
        `kept frame #${b.bestIndex + 1} of ${b.framesScored} · sharpness ${b.assessment.sharpness.toFixed(0)} · ${b.elapsedMs.toFixed(0)} ms${b.assessment.issues.length ? ' · ' + b.assessment.issues.join(', ') : ''}`,
      )
      loadSource(await loadCameraFrame(b.bitmap), 'camera burst winner')
    } catch (err) {
      setError((err as Error).message)
      setBurstInfo(null)
    } finally {
      setBusy(false)
    }
  }

  const quality = useMemo(() => (source ? assessFrame(source.pixels) : null), [source])
  const stageState = (s: SummonStage) => {
    const done = [...progress].reverse().find((p) => p.stage === s && p.status === 'done')
    const started = progress.some((p) => p.stage === s && p.status === 'start')
    return done ? 'done' : started && busy ? 'active' : 'idle'
  }
  const camFailure = 'failure' in cam.state ? cam.state.failure : null

  return (
    <section className="mx-auto max-w-[1400px] p-4 md:p-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className={label}>Lab · Summon vision engine</p>
          <h1 className="font-display text-3xl text-bone md:text-4xl">Isolate. Extract. Anchor.</h1>
        </div>
        <p className="max-w-md font-mono text-xs text-bone/60">
          Frames stay on this device. Only the small product-only JPEG shown below would ever be sent for identification.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* ── left: source ── */}
        <div className="space-y-4">
          <div className={card}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className={`${btnPrimary} cursor-pointer`}>
                Upload photo
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onUpload} />
              </label>
              <button
                className={btnGhost}
                onClick={() => void openScene('synthetic', backend, null)}
              >
                Synthetic scene
              </button>
              <select
                aria-label="Demo product"
                className="rounded-full border-[3px] border-bone bg-void px-3 py-1.5 font-mono text-xs uppercase tracking-wider max-md:min-h-11"
                value=""
                onChange={(e) => e.target.value && void openScene(e.target.value, backend)}
              >
                <option value="">Demo product...</option>
                {DEMO_PRODUCTS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              {cam.state.status === 'granted' ? (
                <>
                  <button className={btnPrimary} onClick={capture} disabled={busy}>
                    Capture sharpest of 30
                  </button>
                  <button className={btnGhost} onClick={() => void cam.flip()}>
                    Flip
                  </button>
                  <button className={btnGhost} onClick={cam.stop}>
                    Stop camera
                  </button>
                </>
              ) : (
                <button className={btnGhost} onClick={() => void cam.start()} disabled={cam.state.status === 'requesting' || cam.state.status === 'insecure-context'}>
                  {cam.state.status === 'requesting' ? 'Waiting for permission...' : 'Open camera'}
                </button>
              )}
            </div>

            <p className={`${label} mb-2`}>
              camera: <span className="text-bone">{cam.state.status}</span>
              {burstInfo && <span className="ml-3 normal-case tracking-normal text-ecto">{burstInfo}</span>}
            </p>
            {camFailure && (
              <div role="alert" className="mb-3 rounded-2xl border-[3px] border-candy bg-void p-3 text-sm">
                <p className="font-semibold text-candy">{camFailure.message}</p>
                <p className="mt-1 text-bone/80">{camFailure.hint}</p>
              </div>
            )}
            <video ref={cam.videoRef} className={cam.state.status === 'granted' ? 'mb-3 max-h-64 w-full rounded-2xl border-[3px] border-bone bg-void object-contain' : 'hidden'} playsInline muted />

            {error && (
              <div role="alert" className="mb-3 rounded-2xl border-[3px] border-blood bg-void p-3 text-sm text-bone">
                {error}
              </div>
            )}

            {source ? (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className={label}>tap mode</span>
                  {(['add', 'remove'] as const).map((m) => (
                    <button key={m} aria-pressed={tapMode === m} className={`${btn} ${tapMode === m ? 'bg-violet text-bone' : 'bg-void text-bone/70'}`} onClick={() => setTapMode(m)}>
                      {m === 'add' ? '+ add' : '- remove'}
                    </button>
                  ))}
                  <button className={btnGhost} onClick={() => tap(0.5, 0.5)} disabled={busy}>
                    Select centre
                  </button>
                  <button className={btnGhost} onClick={undo} disabled={prompts.length === 0}>
                    Undo
                  </button>
                  <button
                    className={btnGhost}
                    onClick={() => {
                      setPrompts(resetTaps())
                      clearResult()
                    }}
                  >
                    Reset
                  </button>
                  <label className="ml-auto flex items-center gap-2 font-mono text-xs text-bone/70">
                    <input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> mask
                  </label>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Tap the product to select it"
                  className="relative mx-auto w-full max-w-[560px] cursor-crosshair overflow-hidden rounded-2xl border-[3px] border-bone bg-void"
                  style={{ aspectRatio: `${source.width} / ${source.height}` }}
                  onClick={onCanvasClick}
                  onKeyDown={(e) => e.key === 'Enter' && tap(0.5, 0.5)}
                >
                  <canvas ref={baseRef} className="absolute inset-0 h-full w-full" />
                  <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
                  {prompts.map((p, i) => (
                    <span
                      key={i}
                      className={`pointer-events-none absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-bone font-mono text-xs font-bold text-void ${p.kind === 'add' ? 'bg-ecto' : 'bg-blood'}`}
                      style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                    >
                      {p.kind === 'add' ? '+' : '-'}
                    </span>
                  ))}
                  {busy && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-void/50 font-mono text-xs uppercase tracking-[0.3em] text-ecto motion-safe:animate-pulse">possessing...</div>}
                </div>
                <p className="mt-2 text-center font-mono text-[11px] text-bone/50">
                  {source.name} · {source.width}x{source.height}
                  {source.originalWidth !== source.width ? ` (from ${source.originalWidth}x${source.originalHeight})` : ''}
                </p>
              </>
            ) : (
              <p className="py-12 text-center text-bone/60">Upload a product photo, open the camera, or load the synthetic scene. Then tap the product.</p>
            )}
          </div>

          {quality && (
            <div className={card}>
              <p className={label}>frame quality (local)</p>
              <p className="mt-1 font-mono text-sm">
                sharpness {quality.sharpness.toFixed(0)} · mean luma {quality.exposure.mean.toFixed(0)} · contrast {quality.exposure.stdDev.toFixed(0)}
              </p>
              {quality.issues.length === 0 ? (
                <p className="mt-1 text-sm text-ecto">Looks usable.</p>
              ) : (
                <ul className="mt-1 list-disc pl-5 text-sm text-candy">
                  {quality.issues.map((i) => (
                    <li key={i}>{QUALITY_HINTS[i]}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* ── right: results ── */}
        <div className="space-y-4">
          <div className={card}>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <p className={label}>pipeline</p>
              <select
                aria-label="Segmentation backend"
                className="rounded-full border-[3px] border-bone bg-void px-3 py-1 font-mono text-xs"
                value={backend}
                onChange={(e) => {
                  const b = e.target.value as Backend
                  setBackend(b)
                  if (source) void run(source, prompts, b)
                }}
              >
                <option value="auto">auto (MediaPipe, else colour)</option>
                <option value="mediapipe">MediaPipe only</option>
                <option value="floodfill">colour fallback only</option>
              </select>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <p className={`font-mono text-xs ${model.state === 'failed' ? 'text-blood' : model.state === 'ready' && !model.text.startsWith('fallback') ? 'text-ecto' : model.state === 'ready' ? 'text-candy' : 'text-bone/60 motion-safe:animate-pulse'}`}>model: {model.text}</p>
              {(model.state === 'failed' || model.text.startsWith('fallback')) && (
                <button
                  className={btnGhost}
                  onClick={() => {
                    releaseSegmenter(0)
                    setModelTry((n) => n + 1)
                  }}
                >
                  Retry model
                </button>
              )}
            </div>
            <ol className="grid grid-cols-5 gap-2">
              {SUMMON_STAGES.map((s) => {
                const st = stageState(s)
                const ms = [...progress].reverse().find((p) => p.stage === s && p.status === 'done')?.ms
                return (
                  <li
                    key={s}
                    className={`rounded-xl border-2 p-1 text-center font-mono text-[9px] uppercase tracking-normal sm:p-2 sm:text-[10px] sm:tracking-wider ${st === 'done' ? 'border-ecto text-ecto' : st === 'active' ? 'border-violet text-violet motion-safe:animate-pulse' : 'border-bone/20 text-bone/40'}`}
                  >
                    {s}
                    <div className="mt-1 text-xs normal-case">{ms === undefined ? '-' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms.toFixed(0)} ms`}</div>
                  </li>
                )
              })}
            </ol>
            {result && (
              <p className="mt-3 font-mono text-xs text-bone/70">
                backend <span className="text-bone">{result.backend}</span> · product {(result.areaFraction * 100).toFixed(1)}% of frame · total {result.timings.total.toFixed(0)} ms
                {source?.truth && (
                  <>
                    {' '}
                    · IoU vs truth <span className="text-ecto">{iou(result.workingMask, source.truth).toFixed(3)}</span>
                  </>
                )}
              </p>
            )}
            {result?.fallbackReason && <p className="mt-2 text-sm text-candy">Fallback: {result.fallbackReason}</p>}
          </div>

          <div className={card}>
            <p className={`${label} mb-2`}>cutout · anchor · silhouette</p>
            {result && urls ? (
              <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.5fr)]">
                <div className={`relative mx-auto w-full max-w-[420px] rounded-2xl border-[3px] border-bone ${checker}`} style={{ aspectRatio: `${result.size.w} / ${result.size.h}` }}>
                  <img src={urls.cutout} alt="Extracted product on a transparent background" className="absolute inset-0 h-full w-full" />
                  <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                    <polygon points={result.polygon.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#8B5CF6" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                  </svg>
                  <div
                    aria-label="Face anchor"
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-dashed border-ecto"
                    style={{
                      left: `${result.faceAnchor.x * 100}%`,
                      top: `${result.faceAnchor.y * 100}%`,
                      width: `${(result.faceAnchor.width ?? result.faceAnchor.scale) * 100}%`,
                      height: `${(result.faceAnchor.height ?? result.faceAnchor.scale * 0.8) * 100}%`,
                    }}
                  >
                    <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ecto" />
                  </div>
                </div>
                <dl className="space-y-1 font-mono text-xs text-bone/80">
                  <dt className={label}>cutout</dt>
                  <dd>
                    {result.size.w}x{result.size.h} · {(result.cutoutBlob.size / 1024).toFixed(0)} KB png
                  </dd>
                  <dt className={`${label} pt-2`}>mask</dt>
                  <dd>
                    <a className="text-violet underline" href={urls.mask} target="_blank" rel="noreferrer">
                      {(result.maskBlob.size / 1024).toFixed(0)} KB png
                    </a>{' '}
                    (aligned)
                  </dd>
                  <dt className={`${label} pt-2`}>face anchor</dt>
                  <dd>
                    x {result.faceAnchor.x.toFixed(3)} y {result.faceAnchor.y.toFixed(3)}
                    <br />
                    scale {result.faceAnchor.scale.toFixed(3)} · conf {(result.faceAnchor.confidence ?? 0).toFixed(2)}
                  </dd>
                  <dt className={`${label} pt-2`}>silhouette</dt>
                  <dd>{result.polygon.length} points</dd>
                </dl>
              </div>
            ) : (
              <p className="py-8 text-center text-bone/50">{busy ? 'Working...' : 'No result yet. Tap the product.'}</p>
            )}
          </div>

          {result && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className={card}>
                <p className={`${label} mb-2`}>colours</p>
                <ul className="flex flex-wrap gap-2">
                  {result.colors.map((c) => (
                    <li key={c} className="flex items-center gap-2 font-mono text-xs">
                      <span className="h-6 w-6 rounded-full border-2 border-bone" style={{ background: c }} />
                      {c}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex items-center gap-2 font-mono text-xs">
                  <span className="h-6 w-6 rounded-full border-[3px] border-bone" style={{ background: result.accent, boxShadow: `0 0 0 3px #0B0A10, 0 0 0 5px ${result.accent}` }} />
                  accent {result.accent}
                </p>
              </div>
              <div className={card}>
                <p className={`${label} mb-2`}>identify crop (the only upload)</p>
                <img
                  src={`data:${result.identifyCrop.mimeType};base64,${result.identifyCrop.base64}`}
                  alt="Product-only crop that would be sent for identification"
                  className="max-h-40 rounded-xl border-2 border-bone/40 bg-white"
                />
                <p className="mt-2 font-mono text-xs text-bone/70">
                  {result.identifyCrop.width}x{result.identifyCrop.height} jpeg · {(result.identifyCrop.bytes / 1024).toFixed(1)} KB · background removed
                </p>
                <button className={`${btnGhost} mt-3`} onClick={() => void identify()} disabled={identity.busy}>
                  {identity.busy ? 'Asking the Spirit...' : 'Identify with the Spirit'}
                </button>
                {identity.error && (
                  <p role="alert" className="mt-2 text-sm text-blood">
                    {identity.error}
                  </p>
                )}
                {identity.res && (
                  <div className="mt-2 font-mono text-xs text-bone/80" aria-live="polite">
                    <p>
                      <span className={identity.res.mode === 'offline' ? 'text-candy' : 'text-ecto'}>
                        {identity.res.mode === 'offline' ? 'OFFLINE SPIRIT (not AI)' : identity.res.mode}
                      </span>
                      {identity.res.fallbackReason ? ` · ${identity.res.fallbackReason}` : ''}
                    </p>
                    <p className="mt-1">
                      {identity.res.data.productName ?? 'unnamed'} · {identity.res.data.category} · {identity.res.data.defaultPersonality}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
