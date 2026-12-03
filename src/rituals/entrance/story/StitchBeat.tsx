import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { Eraser, Plus } from 'lucide-react'
import { Chip } from '@/components/ui/Chip'
import { ErrorState } from '@/components/ui/ErrorState'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { useSfx } from '@/engine/audio'
import type { FusionCanvas } from '@/engine/fusion/compose'
import { FusionRunError, runFusion, type FusionResult } from '@/engine/fusion/runFusion'
import { loadImage } from '@/services/images'
import { spirit } from '@/services/spirit'
import { useReducedMotion } from '@/state/session'
import { COPY } from '../copy'
import { STITCH_PAIR, demoCutout } from '../heroSpecimen'
import type { DemoCrypt } from '../useDemoCrypt'
import { createStepPacer, type StepPacer } from './stepPacer'

const C = COPY.rite.stitch
/** Each real loader step stays readable for at least this long (the result waits for the last one). */
const STEP_MIN_MS = 250

type State =
  | { s: 'idle' }
  | { s: 'running'; step: number }
  | { s: 'sewing' | 'done'; r: FusionResult; clean: string; baked: string }
  | { s: 'error'; code: string; reasons: string[] }

async function canvasUrl(c: FusionCanvas): Promise<string> {
  const blob =
    'convertToBlob' in c
      ? await c.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'))
  return URL.createObjectURL(blob)
}

/**
 * Stitch exhibit: the REAL fusion engine (runFusion) on two demo creatures, run in the browser with the labelled spirit.
 * Nothing is persisted (persistFusion is never called), so the Crypt is unchanged. The seam is drawn from the real seamPath
 * and stitch marks the engine returned; the timeline waits for the real result, never a fake delay. Loader steps follow
 * the real progress events, each held on screen for STEP_MIN_MS so they can be read.
 */
export function StitchBeat({ crypt }: { crypt: DemoCrypt }) {
  const [state, setState] = useState<State>({ s: 'idle' })
  const reduced = useReducedMotion()
  const play = useSfx()
  const scope = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)
  const pacer = useRef<StepPacer | null>(null)
  const urls = useRef<string[]>([])
  const { contextSafe } = useGSAP({ scope })
  const a = crypt.pair(STITCH_PAIR[0])
  const b = crypt.pair(STITCH_PAIR[1])

  useEffect(
    () => () => {
      abort.current?.abort()
      pacer.current?.cancel()
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  const flash = contextSafe(() => {
    if (reduced) return
    const q = gsap.utils.selector(scope)
    gsap
      .timeline()
      .set(q('[data-flash]'), { opacity: 0 })
      .to(q('[data-flash]'), { opacity: 0.85, duration: 0.08, ease: 'steps(2)' })
      .to(q('[data-flash]'), { opacity: 0, duration: 0.18 })
      .to(q('[data-flash]'), { opacity: 0.6, duration: 0.06, ease: 'steps(2)' }, '+=0.12')
      .to(q('[data-flash]'), { opacity: 0, duration: 0.4 })
  })

  const pull = async () => {
    if (!a || !b || state.s === 'running' || state.s === 'sewing') return
    play('leverClunk')
    play('machinePowerUp', { delaySec: 0.22 })
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    pacer.current?.cancel()
    // steps advance only on real events; the pacer just keeps each one on screen long enough to read
    const steps = createStepPacer((step) => setState((st) => (st.s === 'running' ? { s: 'running', step } : st)), {
      minMs: STEP_MIN_MS,
      now: () => performance.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h),
    })
    pacer.current = steps
    setState({ s: 'running', step: 0 })
    steps.push(0)
    try {
      const [ia, ib] = await Promise.all([loadImage(a.product.cutout), loadImage(b.product.cutout)])
      if (ctl.signal.aborted) return
      steps.push(1)
      const r = await runFusion(
        { creature: a.creature, product: a.product, cutout: ia },
        { creature: b.creature, product: b.product, cutout: ib },
        {
          // the landing never spends provider quota: the offline spirit writes the concept (labelled), the geometry is real
          fuse: (req, o) => spirit.fuse(req, { ...o, offlineOnly: true }),
          onProgress: (e) => {
            if (ctl.signal.aborted) return
            if (e.stage === 'concept') steps.push(2)
            if (e.stage === 'combine') steps.push(3)
          },
        },
        ctl.signal,
      )
      const clean = await canvasUrl(r.canvas)
      const baked = URL.createObjectURL(r.cutoutBlob)
      urls.current.push(clean, baked)
      if (ctl.signal.aborted) return
      await steps.settled()
      if (ctl.signal.aborted) return
      play('lightningCrack')
      play('thunderRumble', { delaySec: 0.1 })
      flash()
      setState({ s: reduced ? 'done' : 'sewing', r, clean, baked })
    } catch (e) {
      steps.cancel()
      if (ctl.signal.aborted) return
      play('uiError')
      if (e instanceof FusionRunError) setState({ s: 'error', code: e.code, reasons: e.reasons })
      else setState({ s: 'error', code: 'unexpected', reasons: [e instanceof Error ? e.message : String(e)] })
    }
  }

  // sew the real seam shut once the result exists
  useGSAP(
    () => {
      if (state.s !== 'sewing') return
      const q = gsap.utils.selector(scope)
      const marks = q('[data-stitch]')
      const t = gsap.timeline({
        onComplete: () => {
          play('successChime')
          setState((st) => (st.s === 'sewing' ? { ...st, s: 'done' } : st))
        },
      })
      t.fromTo(q('[data-seam]'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.6, ease: 'power1.inOut' }, 0)
      t.fromTo(marks, { opacity: 0, scale: 0.2, transformOrigin: '50% 50%' }, { opacity: 1, scale: 1, duration: 0.18, stagger: 1.5 / Math.max(1, marks.length), ease: 'back.out(2)' }, 0.1)
      marks.forEach((_, i) => t.call(() => play('stitchTick', { pitch: 0.85 + (0.6 * i) / Math.max(1, marks.length) }), [], 0.1 + (1.5 * i) / Math.max(1, marks.length)))
    },
    { scope, dependencies: [state.s] },
  )

  const reset = () => {
    abort.current?.abort()
    pacer.current?.cancel()
    urls.current.forEach((u) => URL.revokeObjectURL(u))
    urls.current = []
    setState({ s: 'idle' })
  }

  if (!a || !b) return null
  const busy = state.s === 'running' || state.s === 'sewing'
  const result = state.s === 'sewing' || state.s === 'done' ? state : null

  return (
    <figure className="m-0 lg:mr-0 lg:ml-auto lg:max-w-[56rem]">
      {/* table + result label form one composed view at lg: the label sits over the table's right side and the fused
          cutout is inset to the left of it, so the label never covers the product. Below lg the label follows the table. */}
      <div className="relative">
      <Panel variant="inset" padding="none" className="relative overflow-hidden">
        <div ref={scope} className="stitch-table relative min-h-[360px] md:min-h-[520px]">
          <span data-flash aria-hidden className="stitch-flash absolute inset-0 z-(--z-fx)" />
          {!result && (
            <div className="absolute inset-x-0 top-6 bottom-24 flex items-end justify-center gap-2 px-6 md:gap-6" data-state={state.s}>
              {[a, b].map((p, i) => (
                <div key={p.creature.id} className="flex h-full flex-col items-center justify-end">
                  <img
                    src={demoCutout(STITCH_PAIR[i])}
                    width={p.product.cutoutSize.w}
                    height={p.product.cutoutSize.h}
                    alt={`${p.creature.name}, ${p.product.name}`}
                    loading="lazy"
                    className="h-[90%] w-auto object-contain transition-transform duration-700 ease-[var(--ease-in-out)] motion-off:transition-none"
                    style={{ transform: busy ? `translateX(${i === 0 ? 18 : -18}%) rotate(${i === 0 ? 4 : -4}deg)` : undefined }}
                  />
                  <span className="mt-2 font-mono text-micro text-ash uppercase tracking-label">{p.creature.name}</span>
                </div>
              ))}
              <Plus aria-hidden className="absolute top-[42%] left-1/2 size-6 -translate-x-1/2 text-dust" strokeWidth={1.75} />
            </div>
          )}

          {result && <FusedView r={result.r} src={state.s === 'done' ? result.baked : result.clean} sewing={state.s === 'sewing'} />}

          <div className="absolute inset-x-4 bottom-4 z-(--z-panel) flex flex-wrap items-end justify-between gap-3">
            <div aria-live="polite" className="min-w-0">
              {state.s === 'running' && <RitualLoader size="sm" layout="inline" steps={[...C.steps]} activeStep={state.step} className="rounded-panel bg-crypt/90 p-3" />}
            </div>
            {result ? (
              <StickerButton variant="ghost" size="sm" className="min-h-11" onClick={reset} disabled={state.s === 'sewing'} disabledReason={C.busy} icon={<Eraser aria-hidden className="size-4" strokeWidth={1.75} />}>
                {C.again}
              </StickerButton>
            ) : (
              state.s !== 'error' && (
                <StickerButton variant="special" size="md" sound={false} onClick={() => void pull()} disabled={busy} disabledReason={C.busy} icon={<Sigil name="stitch" size={20} />}>
                  {C.lever}
                </StickerButton>
              )
            )}
          </div>
        </div>
      </Panel>
      {result && <FusionLabel r={result.r} />}
      </div>

      {state.s === 'error' && (
        <ErrorState
          className="mt-4"
          title={C.errorTitle}
          whatFailed={state.reasons.join(' ')}
          code={state.code}
          dataSafe
          suggestions={[C.errorRetry]}
          onRetry={() => void pull()}
        />
      )}

      {state.s === 'running' && <div aria-hidden className="mt-5 min-h-[15rem] lg:hidden" />}

      <figcaption className="mt-3 flex items-start gap-3 text-small text-dust">
        <DemoTag className="shrink-0" />
        {C.notSaved}
      </figcaption>
    </figure>
  )
}

function FusedView({ r, src, sewing }: { r: FusionResult; src: string; sewing: boolean }) {
  const { w, h } = r.size
  const d = r.seamPath.map((p, i) => `${i ? 'L' : 'M'}${(p.x * w).toFixed(1)} ${(p.y * h).toFixed(1)}`).join(' ')
  const sw = Math.max(2, Math.min(w, h) * 0.012)
  return (
    <div className="absolute inset-x-0 top-5 bottom-20 flex justify-center lg:right-[calc(22rem+2.5rem)] lg:left-6">
      <div className="relative h-full max-w-full" style={{ aspectRatio: `${w} / ${h}` }}>
        <img src={src} alt={`${r.concept.name}: a fused creature stitched from both parents`} className="absolute inset-0 h-full w-full object-contain" />
        {sewing && (
          <svg aria-hidden viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 h-full w-full overflow-visible">
            <path data-seam d={d} pathLength={1} strokeDasharray="1" strokeDashoffset="1" className="stitch-seam" strokeWidth={sw * 0.6} />
            {r.stitches.map((m) => {
              const dx = (Math.cos(m.angle) * m.length) / 2
              const dy = (Math.sin(m.angle) * m.length) / 2
              return <line key={m.index} data-stitch x1={m.x - dx} y1={m.y - dy} x2={m.x + dx} y2={m.y + dy} className="stitch-seam" strokeWidth={sw} opacity={0} />
            })}
          </svg>
        )}
      </div>
    </div>
  )
}

function FusionLabel({ r }: { r: FusionResult }) {
  const offline = r.spirit.mode === 'offline'
  return (
    <Panel variant="specimen" padding="md" aria-live="polite" className="relative mt-5 md:mr-4 md:ml-auto md:w-[min(100%,28rem)] md:rotate-[-1deg] lg:absolute lg:right-6 lg:bottom-20 lg:m-0 lg:w-[22rem]">
      <div className="flex flex-wrap items-center gap-2">
        <Stamp tone="blood" size="sm" rotate={-5}>
          {C.stamp}
        </Stamp>
        <Chip tone={offline ? 'candy' : 'violet'} variant="outline" size="sm" className="text-void">
          {offline ? C.offline : C.live}
        </Chip>
      </div>
      {/* a <p>, not a heading: nothing may precede the beat h2 in the outline */}
      <p className="mt-3 font-display text-title leading-tight text-void">{r.concept.name}</p>
      <p className="mt-1 text-body font-medium text-void/85">{r.concept.tagline}</p>
      <p className="mt-2 text-small text-void/75">{r.concept.pitch}</p>
      {r.fallback.used && <p className="mt-3 border-t-2 border-dashed border-void/25 pt-2 text-small text-void/75">{C.fallback}</p>}
    </Panel>
  )
}
