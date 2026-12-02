import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerLink } from '@/components/ui/StickerButton'
import { cn } from '@/lib/utils'
import { COPY } from '../copy'
import type { DemoCrypt } from '../useDemoCrypt'
import type { WhisperSample } from '../whispersSample'
import { BrandProof } from './BrandProof'
import { useNearViewport } from './useNearViewport'

const C = COPY.business
/** The Demo Crypt ketchup: the bottle the Haunt exhibit just answered for ("Is this vegan?"). */
const SAMPLE_SLUG = 'sauce-boss'

type SampleState = { s: 'idle' | 'loading' } | { s: 'ready'; sample: WhisperSample } | { s: 'error' }

/** Builds the sample with the real Whispers engine, the first time `near` turns true (engine + lexicon are not first-load code). */
function useWhisperSample(near: boolean): SampleState {
  const [state, setState] = useState<SampleState>({ s: 'idle' })
  useEffect(() => {
    if (!near) return
    let alive = true
    setState((p) => (p.s === 'idle' ? { s: 'loading' } : p))
    import('../whispersSample').then(
      (m) => {
        if (!alive) return
        const sample = m.buildWhisperSample()
        setState(sample ? { s: 'ready', sample } : { s: 'error' })
      },
      () => alive && setState({ s: 'error' }),
    )
    return () => {
      alive = false
    }
  }, [near])
  return state
}

/**
 * The business band: what the pack hears (Whispers, computed by the real engine from labelled demo questions) and
 * the brand controls that make it safe to hand to a company. Not a ritual: it sits between the rite and the closing band.
 */
export function BusinessBand({ crypt }: { crypt: DemoCrypt }) {
  const [ref, near] = useNearViewport<HTMLElement>()
  const state = useWhisperSample(near)
  const pair = crypt.pair(SAMPLE_SLUG)
  const sample = state.s === 'ready' ? state.sample : null
  // bars grow once, on the first paint after the data arrives (reduced motion: transition is off, they simply are there)
  const [grown, setGrown] = useState(false)
  useEffect(() => {
    if (!sample) return
    const id = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(id)
  }, [sample])
  const max = sample ? Math.max(1, ...sample.bars.map((b) => b.count)) : 1

  return (
    <section
      ref={ref}
      id="entrance-business"
      data-ritual="whispers"
      aria-labelledby="entrance-business-title"
      className="beat relative isolate flex flex-col py-12 md:py-16 lg:grid lg:grid-cols-12 lg:gap-x-10 lg:py-20"
    >
      <header className="relative lg:col-span-7 lg:row-start-1">
        <Sigil name="whispers" size={40} strokeWidth={1.5} className="text-violet" />
        <h2 id="entrance-business-title" data-silk-anchor className="mt-4 max-w-[24ch] font-display text-title text-bone">
          {C.title}
        </h2>
        <p data-silk-avoid className="mt-3 max-w-[52ch] text-lead text-ash">
          {C.lead}
        </p>
      </header>

      {/* the finding, printed on a specimen label: the focal object of the band */}
      <div className="relative mt-10 lg:col-span-5 lg:col-start-8 lg:row-span-3 lg:row-start-1 lg:mt-3">
        {sample && pair ? (
          <Panel
            as="aside"
            variant="specimen"
            tape="top"
            padding="md"
            data-silk-avoid
            aria-label={C.about(pair.product.name)}
            className="rotate-[0.8deg] lg:sticky lg:top-28"
          >
            <div className="flex items-center gap-4">
              <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-stamp bg-tomb">
                <CreatureThumb creature={pair.creature} product={pair.product} className="size-full" />
              </span>
              <div className="flex min-w-0 flex-col items-start gap-1.5">
                <p className="font-sans text-heading leading-tight font-semibold text-void [overflow-wrap:anywhere]">{pair.product.name}</p>
                <p className="font-mono text-label text-void/75 uppercase">{C.asked(sample.questions)}</p>
                <DemoTag label={C.demoLabel} title={C.demoTitle} />
              </div>
            </div>
            <p className="mt-5 font-sans text-heading leading-snug font-semibold text-void [text-wrap:balance]">{sample.headline}</p>
            <ul className="mt-4 flex list-none flex-col gap-2 border-t-2 border-dashed border-void/30 pt-3">
              {sample.examples.map((q) => (
                <li key={q.text} lang={q.lang} className="font-mono text-small leading-snug text-void [overflow-wrap:anywhere]">
                  “{q.text}”
                </li>
              ))}
            </ul>
            <p className="mt-4 text-small leading-snug text-void/80">{C.sampleNote(sample.questions, sample.wallTotal)}</p>
          </Panel>
        ) : (
          <FindingPlaceholder state={state} />
        )}
      </div>

      <div className="relative mt-10 lg:col-span-7 lg:row-start-2 lg:mt-12">
        {sample && (
          <>
            <div className="flex items-center gap-3">
              <h3 className="font-mono text-label text-ash uppercase tracking-label">{C.topicsTitle}</h3>
              <DemoTag label={C.demoLabel} title={C.demoTitle} />
            </div>
            <ul aria-label={`${C.topicsTitle}. ${C.demoLabel}`} data-silk-avoid className="mt-3 flex max-w-[34rem] list-none flex-col gap-3.5">
              {sample.bars.map((b, i) => (
                <li key={b.id} className="grid gap-1.5">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-small text-bone">{b.label}</span>
                    <span className="font-mono text-label whitespace-nowrap text-bone tabular-nums">{b.count}</span>
                  </span>
                  <span aria-hidden className="relative block h-2.5 border-l border-rune">
                    <span
                      className={cn(
                        'absolute inset-y-0 left-0 origin-left rounded-r-[4px] transition-transform duration-[450ms] ease-[var(--ease-out)] motion-off:transition-none',
                        b.gap ? 'gap-hatch' : 'bg-violet',
                      )}
                      style={{ width: `${Math.max((b.count / max) * 100, 2)}%`, transform: `scaleX(${grown ? 1 : 0})`, transitionDelay: `${i * 70}ms` }}
                    />
                  </span>
                  {b.gap && (
                    <span className="inline-flex items-center gap-1 font-mono text-micro text-candy uppercase tracking-label">
                      <TriangleAlert aria-hidden className="size-3" strokeWidth={2} />
                      {C.gapMark}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="relative mt-10 lg:col-span-7 lg:row-start-3 lg:mt-12">
        {sample && sample.fixes.length > 0 && (
          <>
            <h3 className="font-mono text-label text-ash uppercase tracking-label">{C.fixTitle}</h3>
            <ol data-silk-avoid className="mt-3 flex max-w-[40rem] list-none flex-col gap-3">
              {sample.fixes.map((f, i) => (
                <li key={f.kind} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 border-t border-slab pt-3">
                  <span aria-hidden className="pt-0.5 font-mono text-label text-dust tabular-nums">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="flex flex-col items-start gap-1.5">
                    <Chip tone="violet" size="sm">
                      {C.fixKinds[f.kind]}
                    </Chip>
                    <span className="max-w-[56ch] text-small text-ash">{f.advice}</span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
        <StickerLink
          to="/whispers?data=demo"
          data-silk-anchor
          variant="secondary"
          icon={<Sigil name="whispers" size={18} strokeWidth={1.75} />}
          className="mt-8 w-full sm:w-auto coarse:min-h-11"
        >
          {C.open}
        </StickerLink>
      </div>

      <div className="lg:col-span-12 lg:row-start-4">
        <BrandProof crypt={crypt} near={near} />
      </div>
    </section>
  )
}

/** Same footprint as the finished label so the page does not jump when the engine answers. */
function FindingPlaceholder({ state }: { state: SampleState }) {
  return (
    <div className="grid min-h-[22rem] place-items-center rounded-stamp border-2 border-dashed border-slab p-6">
      {state.s === 'error' ? (
        <p role="status" className="max-w-[32ch] text-small text-candy">
          {C.error}
        </p>
      ) : (
        <RitualLoader size="sm" layout="inline" label={C.loading} />
      )}
    </div>
  )
}
