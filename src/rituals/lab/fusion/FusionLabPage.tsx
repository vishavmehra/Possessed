import { useEffect, useMemo, useRef, useState } from 'react'
import type { FusionCutPlan } from '@shared/schemas'
import { useCrypt } from '@/state/crypt'
import { loadImage } from '@/services/images'
import { composeFusion, paintStitches, type ComposeResult, type FusionSource } from '@/engine/fusion/compose'
import { validateCutPlan } from '@/engine/fusion/cutPlan'
import { stitchesVisible } from '@/engine/fusion/seams'
import { PROCEDURAL_KINDS, drawProcedural } from './procedural'
import { RunFusionPanel } from './RunFusionPanel'

/** Fusion sandbox: pick two cutouts, tweak the plan, inspect regions / seam / stitches / anchor / fallback. */

interface SourceEntry {
  key: string
  label: string
  load: () => Promise<FusionSource>
}

const loadUrl = async (url: string): Promise<FusionSource> => {
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  await img.decode()
  return img
}

const DEMO_GUESSES = ['sauce-boss', 'grandpa-mug', 'zap-can', 'gravehopper-sneaker', 'maison-spectre', 'dhamaka-cooker', 'telebrick-phone', 'moonwell-pot', 'gloomies-snack', 'dimly-lamp', 'captain-grudge', 'stuckup-memo']

const BROKEN_SEAM = [{ x: 0, y: 0.3 }, { x: 0.8, y: 0.3 }, { x: 0.8, y: 0.6 }, { x: 0.2, y: 0.6 }, { x: 0.2, y: 0.45 }, { x: 1, y: 0.45 }]

interface PlanParams {
  /** share of the canvas taken by the top / left part */
  p: number
  wobble: number
  vertical: boolean
  /** A takes the bottom / right instead */
  swap: boolean
  broken: boolean
}

function labPlan({ p, wobble, vertical, swap, broken }: PlanParams): FusionCutPlan {
  const seam = broken
    ? BROKEN_SEAM
    : Array.from({ length: 9 }, (_, i) => {
        const t = i / 8
        const v = p + wobble * Math.sin(Math.PI * 3 * t)
        return vertical ? { x: v, y: t } : { x: t, y: v }
      })
  const ident = { x: 0, y: 0, scale: 1, rotation: 0 }
  const names = vertical ? ['left', 'right'] : ['top', 'bottom']
  const [a, b] = swap ? [names[1], names[0]] : names
  return {
    version: 1,
    sourceA: { region: a, proportion: swap ? 1 - p : p, transform: ident },
    sourceB: { region: b, proportion: swap ? p : 1 - p, transform: ident },
    seamPath: seam,
  }
}

const Slider = ({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) => (
  <label className="block">
    <span className="flex justify-between font-mono text-[11px] uppercase tracking-widest text-bone/70">
      {label}
      <span className="text-ecto">{fmt ? fmt(value) : value.toFixed(2)}</span>
    </span>
    <input className="mt-1 w-full accent-[#B6FF3B]" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
  </label>
)

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-bone/80">
    <input type="checkbox" className="size-4 accent-[#B6FF3B]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
)

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-[20px] border-[3px] border-bone bg-crypt p-4 shadow-[5px_5px_0_0_#8B5CF6]">
    <h2 className="font-display text-xs uppercase tracking-[0.2em] text-ecto">{title}</h2>
    <div className="mt-3 space-y-3">{children}</div>
  </section>
)

const CHECKER = 'bg-[length:20px_20px] bg-[linear-gradient(45deg,#1d1a27_25%,transparent_25%,transparent_75%,#1d1a27_75%),linear-gradient(45deg,#1d1a27_25%,#120f19_25%,#120f19_75%,#1d1a27_75%)] [background-position:0_0,10px_10px]'

export default function FusionLabPage() {
  const products = useCrypt((s) => s.products)
  const [demo, setDemo] = useState<string[]>([])
  const [extra, setExtra] = useState<SourceEntry[]>([])
  const [keyA, setKeyA] = useState('proc:bottle')
  const [keyB, setKeyB] = useState('proc:mug')
  const touched = useRef(false)
  const [imgA, setImgA] = useState<FusionSource | null>(null)
  const [imgB, setImgB] = useState<FusionSource | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [p, setP] = useState(0.4)
  const [wobble, setWobble] = useState(0.03)
  const [vertical, setVertical] = useState(false)
  const [swap, setSwap] = useState(false)
  const [broken, setBroken] = useState(false)
  const [forceCollage, setForceCollage] = useState(false)
  const [bake, setBake] = useState(false)
  const [showRegions, setShowRegions] = useState(false)
  const [showSeam, setShowSeam] = useState(true)
  const [showStitches, setShowStitches] = useState(true)
  const [showAnchor, setShowAnchor] = useState(true)
  const [showPolygon, setShowPolygon] = useState(false)
  const [progress, setProgress] = useState(1)
  const [playing, setPlaying] = useState(false)

  const [result, setResult] = useState<ComposeResult | null>(null)
  const [composeError, setComposeError] = useState<string | null>(null)
  const [cutoutUrl, setCutoutUrl] = useState<string | null>(null)
  const [maskUrl, setMaskUrl] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  /* ── catalogue of sources ── */
  useEffect(() => {
    void useCrypt.getState().load().catch(() => undefined)
    let dead = false
    void Promise.all(
      DEMO_GUESSES.map(async (n) => {
        try {
          const r = await fetch(`/assets/demo/${n}.png`, { method: 'HEAD' })
          return r.ok && (r.headers.get('content-type') ?? '').startsWith('image/') ? n : null
        } catch {
          return null
        }
      }),
    ).then((found) => {
      if (dead) return
      const names = found.filter((x): x is string => !!x)
      setDemo(names)
      if (names.length >= 2 && !touched.current) {
        setKeyA(`demo:${names[0]}`)
        setKeyB(`demo:${names[1]}`)
      }
    })
    return () => {
      dead = true
    }
  }, [])

  const catalog = useMemo<SourceEntry[]>(
    () => [
      ...PROCEDURAL_KINDS.map((k) => ({ key: `proc:${k}`, label: `procedural · ${k}`, load: async () => drawProcedural(k) as FusionSource })),
      ...demo.map((n) => ({ key: `demo:${n}`, label: `/assets/demo/${n}.png`, load: () => loadUrl(`/assets/demo/${n}.png`) })),
      ...Object.values(products).map((pr) => ({ key: `crypt:${pr.id}`, label: `crypt · ${pr.name}${pr.isDemo ? ' (demo)' : ''}`, load: () => loadImage(pr.cutout) as Promise<FusionSource> })),
      ...extra,
    ],
    [demo, products, extra],
  )
  const catalogRef = useRef(catalog)
  catalogRef.current = catalog

  useEffect(() => {
    let dead = false
    const load = (key: string, set: (s: FusionSource) => void) =>
      catalogRef.current
        .find((e) => e.key === key)
        ?.load()
        .then((s) => !dead && (set(s), setLoadError(null)))
        .catch((e: unknown) => !dead && setLoadError(`could not load "${key}": ${e instanceof Error ? e.message : String(e)}`))
    void load(keyA, setImgA)
    void load(keyB, setImgB)
    return () => {
      dead = true
    }
  }, [keyA, keyB])

  /* ── plan + compose ── */
  const plan = useMemo(() => labPlan({ p, wobble, vertical, swap, broken }), [p, wobble, vertical, swap, broken])
  const validation = useMemo(() => validateCutPlan(plan), [plan])
  useEffect(() => {
    if (!imgA || !imgB) return
    let dead = false
    const t = setTimeout(() => {
      composeFusion(imgA, imgB, plan, { forceCollage, bakeStitches: bake, names: { a: keyA, b: keyB } })
        .then((r) => !dead && (setResult(r), setComposeError(null)))
        .catch((e: unknown) => !dead && setComposeError(e instanceof Error ? e.message : String(e)))
    }, 80)
    return () => {
      dead = true
      clearTimeout(t)
    }
  }, [imgA, imgB, plan, forceCollage, bake, keyA, keyB])

  useEffect(() => {
    if (!result) return
    const a = URL.createObjectURL(result.cutoutBlob)
    const b = URL.createObjectURL(result.maskBlob)
    setCutoutUrl(a)
    setMaskUrl(b)
    return () => {
      URL.revokeObjectURL(a)
      URL.revokeObjectURL(b)
    }
  }, [result])

  /* ── draw result + overlays ── */
  useEffect(() => {
    const c = canvasRef.current
    if (!c || !result) return
    const { w, h } = result.size
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.drawImage(result.canvas as CanvasImageSource, 0, 0)
    if (showStitches) {
      ctx.save()
      ctx.globalCompositeOperation = 'source-atop'
      paintStitches(ctx, result.stitches, progress, { size: result.size, glow: progress < 1 ? '#B6FF3B' : undefined })
      ctx.restore()
    }
    const poly = (pts: { x: number; y: number }[]) => {
      ctx.beginPath()
      pts.forEach((q, i) => (i ? ctx.lineTo(q.x * w, q.y * h) : ctx.moveTo(q.x * w, q.y * h)))
      ctx.closePath()
    }
    if (showRegions) {
      for (const [pts, fill, stroke] of [[result.regions.a, 'rgba(139,92,246,0.30)', '#8B5CF6'], [result.regions.b, 'rgba(255,122,26,0.30)', '#FF7A1A']] as const) {
        poly(pts)
        ctx.fillStyle = fill
        ctx.fill()
        ctx.lineWidth = Math.max(2, w / 300)
        ctx.strokeStyle = stroke
        ctx.stroke()
      }
    }
    if (showSeam) {
      ctx.beginPath()
      result.seamPath.forEach((q, i) => (i ? ctx.lineTo(q.x * w, q.y * h) : ctx.moveTo(q.x * w, q.y * h)))
      ctx.lineWidth = Math.max(2, w / 260)
      ctx.strokeStyle = '#B6FF3B'
      ctx.setLineDash([w / 60, w / 90])
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (showPolygon) {
      poly(result.polygon)
      ctx.lineWidth = Math.max(2, w / 260)
      ctx.strokeStyle = '#8B5CF6'
      ctx.stroke()
    }
    if (showAnchor) {
      const { x, y, scale } = result.faceAnchor
      ctx.strokeStyle = '#FF2E63'
      ctx.lineWidth = Math.max(2, w / 260)
      ctx.beginPath()
      ctx.arc(x * w, y * h, (scale * w) / 2, 0, Math.PI * 2)
      ctx.moveTo(x * w - 12, y * h)
      ctx.lineTo(x * w + 12, y * h)
      ctx.moveTo(x * w, y * h - 12)
      ctx.lineTo(x * w, y * h + 12)
      ctx.stroke()
    }
  }, [result, progress, showRegions, showSeam, showStitches, showAnchor, showPolygon])

  /* ── sewing animation ── */
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 3500)
      setProgress(t)
      if (t < 1) raf = requestAnimationFrame(tick)
      else setPlaying(false)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  const addUrl = (url: string, label: string) => {
    const key = `extra:${url}`
    setExtra((e) => (e.some((x) => x.key === key) ? e : [...e, { key, label, load: () => loadUrl(url) }]))
    touched.current = true
    setKeyA(key)
  }

  const select = (value: string, set: (v: string) => void, which: 'A' | 'B') => (
    <label className="block">
      <span className="font-mono text-[11px] uppercase tracking-widest text-bone/70">Source {which}</span>
      <select
        className="mt-1 w-full rounded-full border-[3px] border-bone bg-void px-3 py-2 font-mono text-xs text-bone"
        value={value}
        onChange={(e) => {
          touched.current = true
          set(e.target.value)
        }}
      >
        {catalog.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">
      <header className="mb-6">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-bone/60">lab · engine sandbox</p>
        <h1 className="font-display mt-2 text-2xl md:text-4xl">Fusion</h1>
        <p className="mt-2 max-w-2xl font-sans text-sm text-bone/70">
          Two cutouts, one cut plan: regions, seam, stitches and face anchor come from <code className="font-mono text-ecto">src/engine/fusion</code>. Sources are procedural stand-ins or{' '}
          <code className="font-mono">/assets/demo/*.png</code> when present — lab only.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-5">
          <Panel title="Sources">
            {select(keyA, setKeyA, 'A')}
            {select(keyB, setKeyB, 'B')}
            <div className="flex flex-wrap gap-2 font-mono text-[11px]">
              <label className="cursor-pointer rounded-full border-[3px] border-bone px-3 py-1 uppercase tracking-widest hover:bg-bone hover:text-void">
                add file…
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) addUrl(URL.createObjectURL(f), `file · ${f.name}`)
                  }}
                />
              </label>
              <button
                type="button"
                className="rounded-full border-[3px] border-bone px-3 py-1 uppercase tracking-widest hover:bg-bone hover:text-void"
                onClick={() => {
                  const u = window.prompt('Image URL (same origin or CORS-enabled)')
                  if (u) addUrl(u, `url · ${u.slice(-24)}`)
                }}
              >
                add url…
              </button>
            </div>
            {loadError && <p className="font-mono text-xs text-blood">{loadError}</p>}
          </Panel>

          <Panel title="Cut plan">
            <Slider label={vertical ? 'left part' : 'top part'} value={p} min={0.2} max={0.8} step={0.01} onChange={setP} fmt={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="seam wobble" value={wobble} min={0} max={0.1} step={0.005} onChange={setWobble} />
            <div className="grid grid-cols-2 gap-2">
              <Toggle label="vertical split" checked={vertical} onChange={setVertical} />
              <Toggle label="A on bottom/right" checked={swap} onChange={setSwap} />
            </div>
            <Toggle label="inject INVALID plan (self-crossing seam)" checked={broken} onChange={setBroken} />
            <Toggle label="force collage fallback" checked={forceCollage} onChange={setForceCollage} />
            <p className={`font-mono text-[11px] ${validation.ok ? 'text-ecto' : 'text-blood'}`}>
              {validation.ok ? 'validateCutPlan: ok' : `validateCutPlan: ${validation.errors.join(' | ')}`}
            </p>
          </Panel>

          <Panel title="Stitching">
            <Slider label="progress" value={progress} min={0} max={1} step={0.001} onChange={(v) => (setPlaying(false), setProgress(v))} fmt={(v) => `${Math.round(v * 100)}%`} />
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-full border-[3px] border-bone bg-ecto px-4 py-1.5 font-display text-[11px] uppercase tracking-widest text-void shadow-[3px_3px_0_0_#F4EFE6] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                onClick={() => (setProgress(0), setPlaying(true))}
              >
                sew it shut
              </button>
            </div>
            <Toggle label="bake stitches into PNG" checked={bake} onChange={setBake} />
            <div className="grid grid-cols-2 gap-2">
              <Toggle label="regions" checked={showRegions} onChange={setShowRegions} />
              <Toggle label="seam" checked={showSeam} onChange={setShowSeam} />
              <Toggle label="stitches" checked={showStitches} onChange={setShowStitches} />
              <Toggle label="face anchor" checked={showAnchor} onChange={setShowAnchor} />
              <Toggle label="silhouette polygon" checked={showPolygon} onChange={setShowPolygon} />
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Fused result">
            {composeError && <p className="font-mono text-sm text-blood">compose failed: {composeError}</p>}
            {!result && !composeError && <p className="font-mono text-sm text-bone/60">composing…</p>}
            <div className={`grid min-h-[320px] place-items-center rounded-[14px] border-[3px] border-bone/40 p-4 ${CHECKER}`}>
              <canvas ref={canvasRef} className="max-h-[70vh] w-auto max-w-full" aria-label="Fused creature preview" />
            </div>
            {result && (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[11px] text-bone/80 md:grid-cols-3">
                <div>
                  <dt className="text-bone/50">style</dt>
                  <dd className={result.style === 'collage' ? 'text-candy' : 'text-ecto'}>{result.style}</dd>
                </div>
                <div>
                  <dt className="text-bone/50">fallback</dt>
                  <dd>{result.fallback.used ? `yes — ${result.fallback.reasons.join(' | ').slice(0, 90)}` : 'no (plan applied as given)'}</dd>
                </div>
                <div>
                  <dt className="text-bone/50">cutout</dt>
                  <dd>
                    {result.size.w}×{result.size.h}px
                  </dd>
                </div>
                <div>
                  <dt className="text-bone/50">face anchor</dt>
                  <dd>
                    {result.faceAnchor.x.toFixed(2)}, {result.faceAnchor.y.toFixed(2)} · scale {result.faceAnchor.scale.toFixed(2)}
                  </dd>
                </div>
                <div>
                  <dt className="text-bone/50">stitches</dt>
                  <dd>
                    {stitchesVisible(progress, result.stitches.length)} / {result.stitches.length}
                  </dd>
                </div>
                <div>
                  <dt className="text-bone/50">palette</dt>
                  <dd className="flex gap-1">
                    {result.colors.map((c) => (
                      <span key={c} title={c} className="size-4 rounded-full border-2 border-bone" style={{ background: c }} />
                    ))}
                  </dd>
                </div>
              </dl>
            )}
          </Panel>

          <Panel title="Blobs (round-trip check)">
            <div className="flex flex-wrap gap-4 font-mono text-[11px] text-bone/70">
              <figure>
                <div className={`grid size-40 place-items-center rounded-[14px] border-[3px] border-bone/40 ${CHECKER}`}>{cutoutUrl && <img src={cutoutUrl} alt="cutout PNG" className="h-full w-full object-contain" />}</div>
                <figcaption className="mt-1">cutoutBlob {result ? `${Math.round(result.cutoutBlob.size / 1024)} KB` : ''}</figcaption>
              </figure>
              <figure>
                <div className="grid size-40 place-items-center rounded-[14px] border-[3px] border-bone/40 bg-void">{maskUrl && <img src={maskUrl} alt="mask PNG" className="h-full w-full object-contain" />}</div>
                <figcaption className="mt-1">maskBlob {result ? `${Math.round(result.maskBlob.size / 1024)} KB` : ''}</figcaption>
              </figure>
            </div>
          </Panel>

          <RunFusionPanel />
        </div>
      </div>
    </main>
  )
}
