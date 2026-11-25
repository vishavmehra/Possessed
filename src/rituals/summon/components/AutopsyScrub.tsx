/**
 * Product Autopsy (feature-109): scrub from the living creature back through the face anchor, the body mesh, the
 * traced silhouette and the mask to the original photo. Every layer is real data from this Summon run (see
 * hooks/useAutopsy.ts); a layer with no data stays visible as a disabled stop with its reason, and is never drawn.
 * One 2D stage (SVG + images), no second renderer. Reduced motion: hard cut between layers.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import type { Creature, Product } from '@shared/schemas'
import type { AutopsyLayer, AutopsyModel } from '@/engine/autopsy'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Chip } from '@/components/ui/Chip'
import { Slider } from '@/components/ui/slider'
import { useReducedMotion } from '@/state/session'
import { currentPalette } from '@/styles/tokens'
import { cn } from '@/lib/utils'
import type { SummonController } from '../state/useSummon'
import type { Draft } from '../lib/draft'
import { useAutopsy } from '../hooks/useAutopsy'
import { anchorBox, autopsyCopy, availableStops, edgePath, layerCaption, polygonPoints, scrubStops, type Caption } from '../lib/autopsy'
import { fit, useBoxSize } from '../lib/geometry'

type Available<K extends AutopsyLayer['id']> = Extract<AutopsyLayer, { id: K; status: 'available' }>

export function AutopsyScrub({ ctl, d, pair }: { ctl: SummonController; d: Draft; pair: { product: Product; creature: Creature } | null }) {
  const data = useAutopsy(ctl, d, true)
  if (data.status === 'building') return <RitualLoader layout="inline" size="sm" label={autopsyCopy.building} detail={autopsyCopy.buildingDetail} />
  if (data.status === 'failed') {
    return (
      <p role="alert" className="pb-2 text-small text-candy">
        {autopsyCopy.failed} {autopsyCopy.failedHint}
      </p>
    )
  }
  return <Scrub model={data.model} urls={data.urls} size={data.size} d={d} pair={pair} />
}

function Scrub({
  model,
  urls,
  size,
  d,
  pair,
}: {
  model: AutopsyModel
  urls: { cutout: string; mask: string; photo: string }
  size: { w: number; h: number }
  d: Draft
  pair: { product: Product; creature: Creature } | null
}) {
  const reduced = useReducedMotion()
  const sliderId = useId()
  const stops = useMemo(() => availableStops(model), [model])
  const all = useMemo(() => scrubStops(model), [model])
  const [index, setIndex] = useState(0)
  const i = Math.min(index, Math.max(stops.length - 1, 0))
  const active = stops[i]?.layer
  const ctx = { keepOriginal: d.keepOriginal, anchorStatus: d.anchorStatus }
  const caption = active && active.status === 'available' ? layerCaption(active, ctx) : null

  const wellRef = useRef<HTMLDivElement>(null)
  const well = useBoxSize(wellRef)
  const box = well.w ? fit(size.w, size.h, well.w - 24, well.h - 24) : { w: 0, h: 0 }

  // announce each layer once it changes, never on the first paint
  const [announce, setAnnounce] = useState('')
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (caption) setAnnounce(`${caption.name}. ${caption.line}`)
  }, [caption?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!active || active.status !== 'available' || !caption) {
    return <p className="pb-2 text-small text-ash">{autopsyCopy.failedHint}</p>
  }
  const on = (id: AutopsyLayer['id']) => active.id === id
  const baseOpacity = { anchor: 0.85, wireframe: 0.3, polygon: 0.3 }[active.id as 'anchor' | 'wireframe' | 'polygon'] ?? 0
  const missing = all.filter((s) => !s.available)

  return (
    <div className="flex flex-col gap-4 pb-2">
      <p className="text-small text-ash">{autopsyCopy.intro}</p>

      <Panel variant="inset" padding="none" className="overflow-hidden">
        <div ref={wellRef} className="relative grid h-[min(46dvh,340px)] w-full place-items-center">
          <div
            role="img"
            aria-label={`${autopsyCopy.stageLabel}: ${caption.alt}`}
            className="relative"
            style={{ width: box.w, height: box.h }}
            data-autopsy-layer={active.id}
          >
            {/* the cutout stays faintly underneath the line layers so they are read against the real product */}
            <Layer on={baseOpacity > 0} level={baseOpacity} reduced={reduced}>
              <img src={urls.cutout} alt="" draggable={false} className="size-full object-fill" />
            </Layer>

            <Layer on={on('photo')} reduced={reduced}>
              <img src={urls.photo} alt="" draggable={false} className="size-full object-fill" />
            </Layer>

            <Layer on={on('mask')} reduced={reduced}>
              <MaskView layer={all.find((s) => s.id === 'mask')?.layer} />
            </Layer>

            <Layer on={on('polygon')} reduced={reduced}>
              <PolygonView layer={all.find((s) => s.id === 'polygon')?.layer} />
            </Layer>

            <Layer on={on('wireframe')} reduced={reduced}>
              <WireView layer={all.find((s) => s.id === 'wireframe')?.layer} />
            </Layer>

            <Layer on={on('anchor')} reduced={reduced}>
              <AnchorView layer={all.find((s) => s.id === 'anchor')?.layer} />
            </Layer>

            {/* the live creature is only mounted while it is the layer on show */}
            {on('creature') && pair && <CreatureThumb creature={pair.creature} product={pair.product} gaze={false} className="absolute inset-0 size-full scale-[1.35]" />}
          </div>
        </div>
      </Panel>

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <span aria-hidden className="shrink-0 font-mono text-micro uppercase tracking-label text-ash">
            {autopsyCopy.sliderStart}
          </span>
          <Slider
            id={sliderId}
            aria-label={autopsyCopy.depth}
            className="flex-1"
            tone="violet"
            min={0}
            max={Math.max(stops.length - 1, 0)}
            step={1}
            value={[i]}
            disabled={stops.length < 2}
            getAriaValueText={(v) => {
              const l = stops[v]?.layer
              return l && l.status === 'available' ? layerCaption(l, ctx).valueText : ''
            }}
            onValueChange={([v]) => setIndex(v ?? 0)}
          />
          <span aria-hidden className="shrink-0 font-mono text-micro uppercase tracking-label text-ash">
            {autopsyCopy.sliderEnd}
          </span>
        </div>
      </div>

      <CaptionBlock caption={caption} isDemo={model.isDemo} />

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2" aria-label="Autopsy layers">
        {all.map((s) => {
          const pressed = s.available && s.id === active.id
          const reason = s.layer.status === 'missing' ? s.layer.reason : undefined
          return (
            <li key={s.id}>
              <button
                type="button"
                aria-pressed={s.available ? pressed : undefined}
                aria-disabled={!s.available || undefined}
                aria-describedby={reason ? `${sliderId}-${s.id}` : undefined}
                className={cn(
                  'flex min-h-11 w-full items-center justify-between gap-2 rounded-control border px-3 text-left font-sans text-small font-medium transition-colors duration-(--dur-micro)',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)',
                  pressed && 'border-violet bg-violet/15 text-bone',
                  s.available && !pressed && 'border-slab bg-crypt text-ash hover:text-bone',
                  !s.available && 'cursor-not-allowed border-dashed border-slab text-dust',
                )}
                onClick={() => {
                  const at = stops.findIndex((x) => x.id === s.id)
                  if (at >= 0) setIndex(at)
                }}
              >
                <span>{autopsyCopy.stopLabel[s.id]}</span>
                {pressed ? <Check aria-hidden className="size-4 shrink-0 text-violet" strokeWidth={2.5} /> : !s.available && <span className="font-mono text-micro uppercase tracking-label">{autopsyCopy.missingTag}</span>}
              </button>
              {reason && (
                <span id={`${sliderId}-${s.id}`} className="sr-only">
                  {reason}
                </span>
              )}
            </li>
          )
        })}
      </ul>

      {missing.length > 0 && (
        <div className="rounded-control border border-dashed border-slab p-3 text-small text-ash">
          <p className="font-mono text-micro uppercase tracking-label text-dust">{autopsyCopy.missingHead}</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {missing.map((s) => (
              <li key={s.id}>
                <span className="font-semibold text-bone">{autopsyCopy.stopName[s.id]}:</span> {s.layer.status === 'missing' ? s.layer.reason : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  )
}

function CaptionBlock({ caption, isDemo }: { caption: Caption; isDemo: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-sans text-body font-semibold text-bone">{caption.name}</h4>
        <span className="rounded-stamp border border-violet/60 px-1.5 py-0.5 font-mono text-micro uppercase leading-none tracking-label text-[color-mix(in_oklab,var(--color-violet)_55%,var(--color-bone))]">
          {caption.tag}
        </span>
        {isDemo && (
          <Chip tone="candy" variant="outline" size="sm" title="Demo data: illustrative, not from real users">
            Demo data
          </Chip>
        )}
      </div>
      <p className="font-mono text-micro uppercase leading-relaxed tracking-label text-ash">{caption.line}</p>
    </div>
  )
}

/** A stacked layer: always mounted so the fade is a CSS opacity change; a hard cut under reduced motion. */
function Layer({ on, level = 1, reduced, children }: { on: boolean; level?: number; reduced: boolean; children: ReactNode }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0', !reduced && 'transition-opacity duration-(--dur-card) ease-(--ease-out)')} style={{ opacity: on ? level : 0 }}>
      {children}
    </div>
  )
}

function WireView({ layer }: { layer: AutopsyLayer | undefined }) {
  const outline = layer && layer.status === 'available' && layer.id === 'wireframe' ? layer.data.outline : null
  const all = useMemo(() => (outline ? edgePath(outline.points, outline.edges) : ''), [outline])
  const rim = useMemo(() => (outline ? edgePath(outline.points, outline.boundaryEdges) : ''), [outline])
  if (!outline) return null
  return (
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
      <path d={all} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" className="text-violet" />
      <path d={rim} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" className="text-ecto" />
    </svg>
  )
}

function PolygonView({ layer }: { layer: AutopsyLayer | undefined }) {
  const ring = layer && layer.status === 'available' && layer.id === 'polygon' ? layer.data.points : null
  const pts = useMemo(() => (ring ? polygonPoints(ring) : ''), [ring])
  if (!ring) return null
  return (
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
      <polygon points={pts} strokeLinejoin="round" strokeWidth={2} vectorEffect="non-scaling-stroke" className="fill-ecto/10 stroke-ecto" />
    </svg>
  )
}

function AnchorView({ layer }: { layer: AutopsyLayer | undefined }) {
  const anchor = layer && layer.status === 'available' && layer.id === 'anchor' ? layer.data.anchor : null
  if (!anchor) return null
  const b = anchorBox(anchor)
  return (
    <div
      className="absolute rounded-[50%] border-2 border-dashed border-ecto bg-void/10"
      style={{ left: `${b.left}%`, top: `${b.top}%`, width: `${b.width}%`, height: `${b.height}%`, transform: `rotate(${b.rotateDeg}deg)` }}
    >
      <span className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-ecto" />
    </div>
  )
}

/** The mask: a stored image (white = product) shown as a violet silhouette, or a decoded alpha plane painted the same way. */
function MaskView({ layer }: { layer: AutopsyLayer | undefined }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const data = layer && layer.status === 'available' && layer.id === 'mask' ? (layer as Available<'mask'>).data : null
  const alpha = data && 'alpha' in data ? data.alpha : null
  useEffect(() => {
    const c = canvasRef.current
    if (!c || !alpha) return
    c.width = alpha.width
    c.height = alpha.height
    const g = c.getContext('2d')
    if (!g) return
    const img = g.createImageData(alpha.width, alpha.height)
    for (let k = 0; k < alpha.alpha.length; k++) img.data[k * 4 + 3] = (alpha.alpha[k] as number) > 10 ? 255 : 0
    g.putImageData(img, 0, 0)
    // tint the opaque pixels with the violet token
    g.globalCompositeOperation = 'source-in'
    g.fillStyle = currentPalette().violet
    g.fillRect(0, 0, alpha.width, alpha.height)
  }, [alpha])
  if (!data) return null
  if (alpha) return <canvas ref={canvasRef} className="size-full" />
  const url = 'image' in data && data.image.kind === 'url' ? data.image.url : null
  if (!url) return null
  return (
    <div
      className="size-full bg-violet"
      style={{ maskImage: `url("${url}")`, WebkitMaskImage: `url("${url}")`, maskMode: 'luminance', maskSize: '100% 100%', maskRepeat: 'no-repeat', WebkitMaskSize: '100% 100%' }}
    />
  )
}
