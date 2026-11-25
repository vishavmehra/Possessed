/**
 * The focal point: an inset well with the ritual (StageFx) behind whatever the phase shows. Example specimen
 * standing in the circle, live camera with guides, the photo with the REAL mask overlay and tap markers, then the
 * real cutout lifting free and the face anchor editor. The canvas/FX layer is decorative; this section carries
 * the text equivalent.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import { Plus, Minus } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { PermissionState } from '@/components/ui/PermissionState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Meter } from '@/components/ui/Meter'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { useSfx } from '@/engine/audio'
import { currentPalette } from '@/styles/tokens'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import type { BinaryMask } from '@/engine/vision'
import type { SummonController } from '../state/useSummon'
import { StageFx, FLOOR_Y, type StageFxRefs } from './StageFx'
import { AnchorEditor } from './AnchorEditor'
import { previewPair } from './SpecimenLabel'
import type { Draft } from '../lib/draft'
import { useLiftOff } from '../hooks/useLiftOff'
import { boxOnPhoto, photoRect, specimenRect, useBoxSize, type Rect } from '../lib/geometry'
import { exampleCutoutUrl } from '../lib/exampleScene'
import { backendText, copy } from '../lib/copy'

const EXAMPLE_SIZE = { w: 454, h: 1029 }
const PHOTO_PHASES = new Set(['review', 'select', 'isolating', 'refine', 'lifting'])
const TAP_PHASES = new Set(['select', 'isolating', 'refine'])

export interface SummonStageProps {
  ctl: SummonController
  fx: StageFxRefs
  showOriginal: boolean
  skipRef: MutableRefObject<() => void>
  onPickFile: () => void
  className?: string
}

export function SummonStage({ ctl, fx, showOriginal, skipRef, onPickFile, className }: SummonStageProps) {
  const { state, cam, actions } = ctl
  const { phase, source: src, result: res } = state
  const reduced = useReducedMotion()
  const play = useSfx()
  const boxRef = useRef<HTMLDivElement>(null)
  const size = useBoxSize(boxRef)
  const [drag, setDrag] = useState(false)

  const img = src ? { w: src.img.width, h: src.img.height } : null
  const photo = img && size.w ? photoRect(img, size) : null
  const from = res && img && photo ? boxOnPhoto(res.cutoutBox, img, photo) : null
  const to = res && size.w ? specimenRect(res.size, size, FLOOR_Y) : null
  const example = size.w ? specimenRect(EXAMPLE_SIZE, size, FLOOR_Y) : null

  const cutoutUrl = useObjectUrl(res?.cutoutBlob)
  const photoRef = useRef<HTMLDivElement>(null)
  const cutRef = useRef<HTMLDivElement>(null)
  const { skip } = useLiftOff({
    active: phase === 'lifting',
    photo: photoRef,
    cutout: cutRef,
    from,
    to,
    puff: fx.puff,
    ecto: fx.ecto,
    reduced,
    play,
    onDone: actions.liftDone,
  })
  skipRef.current = skip

  const camFailure = 'failure' in cam.state ? cam.state.failure : null
  const dropAllowed = ['intro', 'camera', 'review', 'select', 'refine'].includes(phase)
  const settled = phase === 'specimen' || phase === 'saving'
  // M2: the living creature replaces the still cutout as soon as it lands, on the SUGGESTED face, so the wake is the
  // climax of the lift-off. "Adjust face" swaps it for the editor; confirming wakes it again in the new place.
  const awake = settled && !!state.draft && state.draft.anchorStatus !== 'adjusted'
  const cutImgRef = useRef<HTMLImageElement>(null)
  const [registered, setRegistered] = useState(false)
  useEffect(() => {
    if (!awake) setRegistered(false)
  }, [awake])
  const announce = actions.announce
  const creatureName = state.draft?.name || 'The specimen'
  const onWake = useCallback(() => {
    play('eyeOpen')
    announce(copy.faceAwake(creatureName))
  }, [play, announce, creatureName])

  return (
    <section
      id="summon-stage"
      aria-label={copy.stageLabel}
      data-phase={phase}
      data-backend={res?.backend ?? (ctl.model.status === 'ready' ? ctl.model.backend : 'none')}
      data-mask-area={res ? res.areaFraction.toFixed(4) : undefined}
      className={cn('relative isolate overflow-hidden rounded-panel border border-slab bg-void shadow-[inset_0_2px_14px_color-mix(in_oklab,var(--color-ink)_55%,transparent)]', className)}
      onDragOver={(e) => {
        if (!dropAllowed || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDrag(false)
      }}
      onDrop={(e) => {
        setDrag(false)
        if (!dropAllowed) return
        e.preventDefault()
        const files = [...e.dataTransfer.files]
        if (files.length) void actions.loadFile(files[0]!, files.length - 1)
      }}
    >
      <div aria-hidden className="absolute inset-0">
        <StageFx refs={fx} phase={phase} className="h-full w-full" />
      </div>
      {/* soft vignette so DOM layers read against the 3D lab */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,transparent_60%,color-mix(in_oklab,var(--color-void)_45%,transparent)_100%)]" />

      <div ref={boxRef} className="absolute inset-0">
        {/* text equivalent of the stage (the canvas and FX are decorative) */}
        <div role="img" aria-label={describe(ctl)} className="sr-only" />

        {/* the example specimen standing in the circle */}
        {phase === 'intro' && example && (
          <figure className="absolute m-0" style={rectStyle(example)}>
            <img
              src={exampleCutoutUrl()}
              alt=""
              draggable={false}
              className="size-full select-none object-contain opacity-90 drop-shadow-[0_18px_24px_color-mix(in_oklab,var(--color-ink)_60%,transparent)]"
            />
          </figure>
        )}

        {/* live camera: always mounted so useCamera can attach the stream before the phase renders */}
        <video
          ref={cam.videoRef}
          playsInline
          muted
          aria-hidden
          className={cn('absolute inset-0 size-full object-cover', phase === 'camera' && cam.state.status === 'granted' ? 'block' : 'hidden')}
        />
        {phase === 'camera' && <CameraLayer ctl={ctl} onPickFile={onPickFile} failure={camFailure} />}

        {/* the photo, mask overlay, taps */}
        {src && photo && PHOTO_PHASES.has(phase) && (
          <div ref={photoRef} className="absolute" style={rectStyle(photo)}>
            <PhotoCanvas bitmap={src.img.bitmap} width={src.img.width} height={src.img.height} />
            {/* soft edge so the photo sits IN the lab, not on top of it */}
            <div aria-hidden className="pointer-events-none absolute inset-0 rounded-sticker bg-[radial-gradient(ellipse_at_50%_50%,transparent_62%,color-mix(in_oklab,var(--color-void)_55%,transparent)_100%)]" />
            {res && !showOriginal && <MaskCanvas mask={res.workingMask} />}
            {phase === 'isolating' && <ScanLine />}
            <Brackets locked={!!res && phase !== 'isolating'} />
            {state.prompts.map((p, i) => (
              <span
                key={i}
                aria-hidden
                className={cn(
                  'pointer-events-none absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-pill border-2 border-ink shadow-hard-sm animate-[pop-in_var(--dur-card)_var(--ease-out)_both]',
                  p.kind === 'add' ? 'bg-ecto text-void' : 'bg-blood text-void',
                )}
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
              >
                {p.kind === 'add' ? <Plus className="size-4" strokeWidth={3} /> : <Minus className="size-4" strokeWidth={3} />}
              </span>
            ))}
            {TAP_PHASES.has(phase) && <TapLayer onTap={actions.tap} mode={state.tapMode} />}
          </div>
        )}

        {/* the real cutout: lands over the product, lifts, settles in the circle */}
        {res && to && cutoutUrl && ['lifting', 'specimen', 'saving'].includes(phase) && (
          <div ref={cutRef} className="absolute will-change-transform" style={rectStyle(to)}>
            <img
              src={cutoutUrl}
              alt={`Isolated product cutout, ${res.size.w} by ${res.size.h} pixels`}
              draggable={false}
              className={cn(
                'size-full select-none drop-shadow-[0_22px_26px_color-mix(in_oklab,var(--color-ink)_65%,transparent)] transition-opacity duration-(--dur-panel)',
                awake && registered && 'opacity-0',
              )}
              ref={cutImgRef}
            />
            {awake && state.draft && (
              <AwakeSpecimen
                draft={state.draft}
                url={cutoutUrl}
                size={res.size}
                accent={res.accent}
                reduced={reduced}
                cutout={cutImgRef}
                onReady={setRegistered}
                onWake={onWake}
              />
            )}
            {phase !== 'lifting' && state.draft && ctl.inside && !awake && (
              <AnchorEditor
                anchor={state.draft.anchor}
                status={state.draft.anchorStatus}
                inside={ctl.inside}
                onChange={actions.editDraft}
                announce={actions.announce}
                disabled={phase === 'saving'}
              />
            )}
          </div>
        )}

        {/* M5: the real pipeline steps on the stage corner, so the action row never jumps or falls below the fold */}
        {phase === 'isolating' && (
          <div className="pointer-events-none absolute left-3 top-3 z-(--z-panel) max-w-[min(18rem,calc(100%-1.5rem))] rounded-control border border-slab bg-void/85 px-3 py-2.5 shadow-hard-sm">
            <RitualLoader
              layout="inline"
              size="sm"
              steps={[...copy.stages]}
              activeStep={state.activeStep}
              detail={
                ctl.model.status === 'ready'
                  ? `Method: ${backendText(ctl.model.backend)}`
                  : state.stageDetail === 'loading model'
                    ? copy.loadingModel
                    : copy.modelLoading
              }
            />
          </div>
        )}

        {/* A6: the settle stamp, set in the corner, never over the specimen */}
        {settled && res && (
          <div className="pointer-events-none absolute right-4 top-4 z-(--z-panel)">
            <Stamp tone="ecto" size="sm" rotate={-6} animate={!reduced}>
              {copy.isolatedStamp}
            </Stamp>
          </div>
        )}

        {drag && (
          <div className="absolute inset-3 z-(--z-panel) grid place-items-center rounded-panel border-2 border-dashed border-violet bg-void/80 text-center">
            <p className="font-mono text-label uppercase tracking-label text-bone">{copy.dropActive}</p>
          </div>
        )}
      </div>

      {/* corner captions: mono specimen metadata, never over the product */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2">
        <p className="font-mono text-micro uppercase tracking-label text-ash">
          {phase === 'intro' ? (
            <span className="flex items-center gap-2">
              <DemoTag label="Example" />
              <span className="max-w-[34ch] normal-case tracking-normal">{copy.exampleCaption}</span>
            </span>
          ) : src ? (
            <>
              {/* once the specimen stands, the label's Example tag carries the demo marking (max 2 stamps per view) */}
              {src.kind === 'example' && !settled && <DemoTag label="Example" className="mr-2" />}
              {src.img.width} x {src.img.height} px
            </>
          ) : null}
        </p>
        {res && phase !== 'intro' && (
          <p className="font-mono text-micro uppercase tracking-label text-ash">
            {Math.round(res.areaFraction * 100)}% of frame
          </p>
        )}
      </div>
    </section>
  )
}

/* ───────────── camera ───────────── */

function CameraLayer({ ctl, onPickFile, failure }: { ctl: SummonController; onPickFile: () => void; failure: { code: string; message: string; hint: string; canRetry: boolean; status: string } | null }) {
  const { cam, burst, actions } = ctl
  const s = cam.state.status
  if (s === 'requesting') {
    return (
      <div className="absolute inset-0 grid place-items-center bg-void/60 p-6">
        <RitualLoader label={copy.cameraRequesting} detail={copy.cameraReason} />
      </div>
    )
  }
  if (failure) {
    return (
      <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-void/75 p-4 md:p-8">
        <div className="flex w-full max-w-md flex-col gap-3" data-camera-code={failure.code}>
          {/* PermissionState already carries the recovery steps; only an "unavailable" cause adds information */}
          <PermissionState
            device="camera"
            status={failure.status === 'insecure-context' ? 'insecure' : (failure.status as 'denied' | 'unavailable')}
            onRequest={failure.canRetry ? actions.retryCamera : undefined}
            fallback={{ label: copy.upload, onClick: onPickFile }}
          />
          {failure.status === 'unavailable' && <p className="text-small text-ash">{failure.message}</p>}
        </div>
      </div>
    )
  }
  if (s === 'prompt') {
    return (
      <div className="absolute inset-0 grid place-items-center bg-void/70 p-4">
        <PermissionState device="camera" status="prompt" reason={copy.cameraReason} onRequest={actions.retryCamera} fallback={{ label: copy.upload, onClick: onPickFile }} className="max-w-md" />
      </div>
    )
  }
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-[9%_14%]">
        <Brackets locked={false} big />
        <span className="absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-pill border-2 border-bone/70" />
      </div>
      <p className="pointer-events-none absolute inset-x-4 top-4 text-center font-mono text-label uppercase tracking-label text-bone [text-shadow:0_1px_6px_color-mix(in_oklab,var(--color-ink)_90%,transparent)]">
        {ctl.videoReady ? copy.cameraGuide : copy.captureWaiting}
      </p>
      {burst && (
        <div className="absolute inset-x-6 bottom-14 rounded-control bg-void/80 p-3">
          <Meter label={copy.burst} value={burst.n} max={burst.total} valueText={`frame ${burst.n} of ${burst.total}`} tone="violet" />
        </div>
      )}
    </>
  )
}

/* ───────────── photo layers ───────────── */

function PhotoCanvas({ bitmap, width, height }: { bitmap: ImageBitmap; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    c.width = width
    c.height = height
    try {
      c.getContext('2d')?.drawImage(bitmap, 0, 0)
    } catch {
      // a replaced (closed) bitmap: the next source redraws
    }
  }, [bitmap, width, height])
  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full rounded-sticker shadow-hard" />
}

/** The REAL working mask: violet fill + ecto edge, painted only on mask pixels (opaque count == mask area). */
function MaskCanvas({ mask }: { mask: BinaryMask }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pixels = useMemo(() => paintMask(mask), [mask])
  useEffect(() => {
    const c = ref.current
    if (!c) return
    c.width = mask.width
    c.height = mask.height
    c.getContext('2d')?.putImageData(pixels, 0, 0)
  }, [mask, pixels])
  return (
    <canvas
      ref={ref}
      data-mask-overlay
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full rounded-sticker animate-[fade-in_var(--dur-card)_var(--ease-out)_both]"
    />
  )
}

function paintMask(m: BinaryMask): ImageData {
  const hex = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16))
  const pal = currentPalette()
  const [vr, vg, vb] = hex(pal.violet)
  const [er, eg, eb] = hex(pal.ecto)
  const { width: w, height: h, data } = m
  const out = new ImageData(w, h)
  const o = out.data
  const bg = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || data[y * w + x] === 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!data[i]) continue
      const edge = bg(x - 2, y) || bg(x + 2, y) || bg(x, y - 2) || bg(x, y + 2) || bg(x - 1, y) || bg(x + 1, y) || bg(x, y - 1) || bg(x, y + 1)
      const p = i * 4
      if (edge) {
        o[p] = er!
        o[p + 1] = eg!
        o[p + 2] = eb!
        o[p + 3] = 255
      } else {
        o[p] = vr!
        o[p + 1] = vg!
        o[p + 2] = vb!
        o[p + 3] = 105
      }
    }
  }
  return out
}

function ScanLine() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-sticker motion-off:hidden">
      <style>{'@keyframes summon-scan{from{transform:translateY(-100%)}to{transform:translateY(0)}}'}</style>
      <div className="absolute inset-x-0 top-0 h-full border-b-2 border-ecto bg-gradient-to-b from-transparent via-transparent to-ecto/25 [animation:summon-scan_1.4s_var(--ease-in-out)_infinite_alternate]" />
    </div>
  )
}

function Brackets({ locked, big }: { locked: boolean; big?: boolean }) {
  const c = cn('absolute border-current', big ? 'size-10 border-[3px]' : 'size-6 border-2')
  return (
    <div aria-hidden className={cn('pointer-events-none absolute -inset-2 transition-colors duration-(--dur-card)', locked ? 'text-ecto' : 'text-bone/70')}>
      <span className={cn(c, 'left-0 top-0 border-b-0 border-r-0 rounded-tl-control')} />
      <span className={cn(c, 'right-0 top-0 border-b-0 border-l-0 rounded-tr-control')} />
      <span className={cn(c, 'bottom-0 left-0 border-r-0 border-t-0 rounded-bl-control')} />
      <span className={cn(c, 'bottom-0 right-0 border-l-0 border-t-0 rounded-br-control')} />
    </div>
  )
}

/** pointer taps anywhere on the photo + a keyboard reticle (arrows move, Enter/Space taps, Shift = faster) */
function TapLayer({ onTap, mode }: { onTap: (x: number, y: number) => void; mode: 'add' | 'remove' }) {
  const [ret, setRet] = useState({ x: 0.5, y: 0.5 })
  return (
    <>
      <div
        aria-hidden
        data-tap-layer
        className={cn('absolute inset-0 rounded-sticker', mode === 'add' ? 'cursor-crosshair' : 'cursor-cell')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          onTap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
        }}
      />
      <button
        type="button"
        aria-label={`${copy.reticle} ${mode === 'add' ? 'Adds' : 'Removes'} at ${Math.round(ret.x * 100)} percent across, ${Math.round(ret.y * 100)} percent down.`}
        className="pointer-events-none absolute size-11 -translate-x-1/2 -translate-y-1/2 rounded-pill border-2 border-dashed border-bone opacity-0 shadow-[0_0_0_2px_var(--color-ink),inset_0_0_0_2px_var(--color-ink)] focus-visible:opacity-100"
        style={{ left: `${ret.x * 100}%`, top: `${ret.y * 100}%` }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.08 : 0.02
          const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
          if (move) {
            e.preventDefault()
            setRet((r) => ({ x: Math.min(1, Math.max(0, r.x + move[0]!)), y: Math.min(1, Math.max(0, r.y + move[1]!)) }))
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onTap(ret.x, ret.y)
          }
        }}
      >
        <span aria-hidden className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-ecto" />
      </button>
    </>
  )
}

/* ───────────── the specimen wakes ───────────── */

/**
 * The real creature (shared thumb renderer: rig, blink, breathing, gaze) laid over the cutout. The frame renderer
 * pads the body by a product-dependent amount (pose envelope, head room, shadow), so after the first frame we
 * REGISTER it: measure the opaque bounds of the drawn creature and of the cutout, then resize the canvas box so the
 * creature lands on the product (resizing, not CSS scale, keeps it sharp). It mounts asleep and wakes a beat after
 * it is in place, so the eyes open on screen. No WebGL: the thumb falls back to the still cutout, shown unchanged.
 */
function AwakeSpecimen({
  draft,
  url,
  size,
  accent,
  reduced,
  cutout,
  onReady,
  onWake,
}: {
  draft: Draft
  url: string
  size: { w: number; h: number }
  accent: string
  reduced: boolean
  cutout: RefObject<HTMLImageElement | null>
  onReady: (registered: boolean) => void
  onWake: () => void
}) {
  const [sleeping, setSleeping] = useState(!reduced)
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const [placed, setPlaced] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const cb = useRef({ onReady, onWake })
  cb.current = { onReady, onWake }

  // register once: poll frames until the thumb has drawn, then fit
  useEffect(() => {
    let raf = 0
    let tries = 0
    const done = (b: typeof box) => {
      setBox(b)
      setPlaced(true)
      cb.current.onReady(b !== null)
    }
    const again = () => (tries++ > 240 ? done(null) : void (raf = requestAnimationFrame(step)))
    const step = () => {
      const wrap = wrapRef.current
      const canvas = wrap?.querySelector('canvas')
      const img = cutout.current
      if (!wrap || !img) return done(null)
      if (!canvas) return again()
      const cr = opaqueBounds(canvas)
      if (!cr) return again()
      const pr = imageOpaqueBounds(img)
      const W = wrap.clientWidth
      const H = wrap.clientHeight
      if (!pr || !W || !H) return done(null)
      // both in fractions of their own box -> px of the rect (the wrapper starts equal to the rect)
      const c = { x0: cr.x0 * W, x1: cr.x1 * W, y0: cr.y0 * H, y1: cr.y1 * H }
      const p = { x0: pr.x0 * W, x1: pr.x1 * W, y0: pr.y0 * H, y1: pr.y1 * H }
      const s = ((p.y1 - p.y0) / (c.y1 - c.y0) + (p.x1 - p.x0) / (c.x1 - c.x0)) / 2
      if (!Number.isFinite(s) || s <= 0 || s > 6) return done(null)
      const cx = (c.x0 + c.x1) / 2
      done({ left: (p.x0 + p.x1) / 2 - s * cx, top: p.y1 - s * c.y1, width: s * W, height: s * H })
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [cutout])

  // wake a beat after it is in place
  useEffect(() => {
    if (!placed) return
    const t = window.setTimeout(
      () => {
        setSleeping(false)
        if (box) cb.current.onWake()
      },
      reduced ? 0 : 450,
    )
    return () => window.clearTimeout(t)
  }, [placed, reduced, box])

  // only the anchor + personality change the drawn creature; ignore unrelated draft edits (typing a fact)
  const key = `${draft.anchor.x}|${draft.anchor.y}|${draft.anchor.scale}|${draft.personalityId}|${draft.name}`
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pair = useMemo(() => previewPair(draft, url, size, accent), [key, url, size, accent])
  return (
    <div
      ref={wrapRef}
      aria-hidden
      data-awake={sleeping ? 'asleep' : 'awake'}
      className={cn('pointer-events-none absolute transition-opacity duration-(--dur-panel)', box ? 'opacity-100' : 'inset-0 opacity-0')}
      style={box ?? undefined}
    >
      <CreatureThumb creature={pair.creature} product={pair.product} sleeping={sleeping} className="h-full w-full" />
    </div>
  )
}

/** Opaque bounds (alpha > 40) as fractions 0..1 of the element, sampled on a coarse grid. Null when empty. */
function opaqueBounds(src: HTMLCanvasElement | HTMLImageElement): { x0: number; x1: number; y0: number; y1: number } | null {
  const w = src instanceof HTMLCanvasElement ? src.width : src.naturalWidth
  const h = src instanceof HTMLCanvasElement ? src.height : src.naturalHeight
  if (!w || !h) return null
  const sw = Math.min(w, 256)
  const sh = Math.max(1, Math.round((h * sw) / w))
  const c = document.createElement('canvas')
  c.width = sw
  c.height = sh
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return null
  try {
    g.drawImage(src, 0, 0, sw, sh)
    const d = g.getImageData(0, 0, sw, sh).data
    let x0 = sw, y0 = sh, x1 = -1, y1 = -1
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (d[(y * sw + x) * 4 + 3]! > 40) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
      }
    }
    return x1 < 0 ? null : { x0: x0 / sw, x1: (x1 + 1) / sw, y0: y0 / sh, y1: (y1 + 1) / sh }
  } catch {
    return null
  }
}
const imageOpaqueBounds = (img: HTMLImageElement) => (img.complete ? opaqueBounds(img) : null)

/* ───────────── helpers ───────────── */

const rectStyle = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h })

function useObjectUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) return setUrl(null)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

function describe(ctl: SummonController): string {
  const { phase, source, result, draft } = ctl.state
  if (phase === 'intro') return copy.exampleCaption
  if (phase === 'camera') return ctl.cam.state.status === 'granted' ? 'Live camera preview with framing guides.' : 'Camera is not running.'
  if (!source) return ''
  const base = `Your photo, ${source.img.width} by ${source.img.height} pixels.`
  if (!result) return `${base} ${ctl.state.prompts.length} taps placed.`
  if (draft && (phase === 'specimen' || phase === 'saving')) {
    const life = draft.anchorStatus === 'adjusted' ? 'The face editor is open.' : `${draft.name || 'The specimen'} is awake on the stage${draft.anchorStatus === 'confirmed' ? ', face confirmed' : ', face not confirmed yet'}.`
    return `Isolated product, ${Math.round(result.areaFraction * 100)} percent of the photo, face at ${Math.round(draft.anchor.x * 100)} percent across, ${Math.round(draft.anchor.y * 100)} percent down. ${life}`
  }
  return `${base} Selection covers ${Math.round(result.areaFraction * 100)} percent of the photo.`
}
