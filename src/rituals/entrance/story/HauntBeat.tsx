import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/input'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { useSfx } from '@/engine/audio'
import { spirit, type SpiritResult } from '@/services/spirit'
import { ease } from '@/styles/motion'
import type { AskResponse } from '@shared/schemas'
import { COPY } from '../copy'
import { HERO } from '../heroSpecimen'
import type { DemoCrypt } from '../useDemoCrypt'

const C = COPY.rite.haunt
const MAX_Q = 120

type State = { s: 'idle' } | { s: 'asking'; q: string } | { s: 'answer'; q: string; r: SpiritResult<AskResponse> } | { s: 'error'; q: string }

/**
 * Haunt exhibit: ask the bottle about itself. Answers come from `spirit.ask` with offlineOnly (the in-browser offline
 * spirit, labelled), grounded in the demo product's label facts only. Nothing is logged to Whispers from here.
 * The first time the exhibit enters the viewport it asks the first sample question through that same path (same label,
 * same chip state), without moving focus or scrolling, so the answer column is never empty on arrival.
 */
export function HauntBeat({ crypt }: { crypt: DemoCrypt }) {
  const [state, setState] = useState<State>({ s: 'idle' })
  const [q, setQ] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const play = useSfx()
  const formId = useId()
  const rootRef = useRef<HTMLElement>(null)
  const pair = crypt.pair(HERO.slug)

  // silent: the first-view auto ask has no user gesture behind it, so it makes no sound (quality bar: no autoplay)
  const ask = async (question: string, silent = false) => {
    if (!pair) return
    const { creature, product } = pair
    const text = question.trim().slice(0, MAX_Q)
    if (!text) {
      setFieldError(C.empty)
      play('uiError')
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    setState({ s: 'asking', q: text })
    if (!silent) play('scanPing', { pitch: 1.2 })
    try {
      const r = await spirit.ask(
        {
          productId: product.id,
          question: text,
          creature: { name: creature.name, personality: creature.personalityCardId, language: creature.voiceConfig.language },
          identity: product.identity,
        },
        { offlineOnly: true },
      )
      setState({ s: 'answer', q: text, r })
    } catch {
      if (!silent) play('uiError')
      setState({ s: 'error', q: text })
    }
  }

  const askChip = (c: string, silent = false) => {
    setQ(c)
    void ask(c, silent)
  }

  // First view: ask the first chip once, exactly as a tap on it would (no focus change, no scroll). It only acts while
  // idle, so it never overrides a question the visitor already asked.
  const onFirstView = useEffectEvent(() => {
    if (state.s === 'idle') askChip(C.chips[0], true)
  })
  const hasPair = pair !== null
  useEffect(() => {
    const el = rootRef.current
    if (!hasPair || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return
        io.disconnect()
        onFirstView()
      },
      { threshold: 0.4 },
    )
    io.observe(el)
    // the offline answer is local and cheap, so it is also ready a moment after load: the column is never empty on arrival
    const t = window.setTimeout(() => {
      io.disconnect()
      onFirstView()
    }, 2500)
    return () => {
      io.disconnect()
      window.clearTimeout(t)
    }
  }, [hasPair])

  if (!pair) return null
  const { creature, product } = pair

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void ask(q)
  }

  const locked = state.s === 'answer'
  const asking = state.s === 'asking'
  // supporting facts the answer already quotes word for word are not repeated under it
  const facts = state.s === 'answer' ? (state.r.data.supportingFacts ?? []).filter((f) => !state.r.data.answer.includes(f)) : []

  return (
    <figure ref={rootRef} className="m-0">
      <Panel variant="inset" padding="none" className="grid overflow-hidden md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        {/* the vessel, with the lock ring round its face */}
        <div className="relative h-[260px] border-b border-slab md:h-auto md:min-h-[420px] md:border-r md:border-b-0">
          <div className="absolute inset-x-6 top-6 bottom-12">
            <CreatureThumb creature={creature} product={product} className="h-full w-full" />
          </div>
          <span className="absolute bottom-4 left-4 flex items-center gap-2 font-mono text-micro text-ash uppercase tracking-label">
            {creature.name}
            <DemoTag />
          </span>
          <span aria-hidden className="absolute top-3 right-3 grid size-11 rotate-6 place-items-center rounded-stamp border-2 border-ink bg-bone font-mono text-micro leading-none font-bold text-void shadow-hard-sm">
            QR
            <br />
            SEAL
          </span>
          {/* AR tracking frame: idle (violet, loose) -> asking (closing) -> locked on the pack (ecto) */}
          <span
            aria-hidden
            data-track={state.s}
            className="pointer-events-none absolute inset-x-14 top-[4.5rem] bottom-[4.5rem] transition-[transform,opacity] duration-500 ease-[var(--ease-out)] motion-off:transition-none"
            style={{ transform: locked ? 'scale(1)' : asking ? 'scale(1.04)' : 'scale(1.12)', opacity: state.s === 'idle' ? 0.5 : 1 }}
          >
            {(['top-0 left-0 border-t-[3px] border-l-[3px] rounded-tl-[10px]', 'top-0 right-0 border-t-[3px] border-r-[3px] rounded-tr-[10px]', 'bottom-0 left-0 border-b-[3px] border-l-[3px] rounded-bl-[10px]', 'bottom-0 right-0 border-r-[3px] border-b-[3px] rounded-br-[10px]'] as const).map((c) => (
              <span key={c} className={`absolute size-7 transition-colors duration-300 ${c} ${locked ? 'border-ecto' : 'border-violet'}`} />
            ))}
          </span>
        </div>

        <div className="flex flex-col gap-4 p-4 md:p-5">
          <div role="group" aria-label={C.samples} className="flex flex-wrap gap-2">
            {C.chips.map((c) => (
              <Chip
                key={c}
                onClick={() => askChip(c)}
                disabled={asking}
                className="min-h-11 whitespace-normal text-left"
              >
                {c}
              </Chip>
            ))}
          </div>
          <form id={formId} onSubmit={onSubmit} className="flex items-end gap-2" noValidate>
            <Field label={C.fieldLabel} error={fieldError} className="min-w-0 flex-1" aside={`${q.length}/${MAX_Q}`}>
              <Input
                ref={inputRef}
                value={q}
                maxLength={MAX_Q}
                placeholder={C.placeholder}
                disabled={asking}
                onChange={(e) => {
                  setQ(e.target.value)
                  if (fieldError) setFieldError(null)
                }}
              />
            </Field>
            <StickerButton type="submit" variant="secondary" size="md" sound={false} loading={asking} loadingLabel={C.ask} disabled={asking}>
              {C.ask}
            </StickerButton>
          </form>

          <div aria-live="polite" className="min-h-[8rem] md:min-h-[13rem]">
            {asking && <RitualLoader size="sm" layout="inline" label={C.asking} />}
            <AnimatePresence mode="wait">
              {state.s === 'answer' && (
                <motion.div
                  key={state.q + state.r.data.answer}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, ease: ease.out }}
                  className="paper rounded-sticker border-2 border-ink p-4 text-void shadow-hard"
                >
                  <p className="flex flex-wrap items-center justify-between gap-2 font-mono text-micro font-bold text-void/60 uppercase tracking-label">
                    <span>“{state.q}”</span>
                    <Chip tone={state.r.mode === 'offline' ? 'candy' : 'violet'} variant="outline" size="sm" className="text-void">
                      {state.r.mode === 'offline' ? C.offline : C.live}
                    </Chip>
                  </p>
                  <p className="mt-2 text-body leading-snug font-medium">{state.r.data.answer}</p>
                  {facts.length > 0 && (
                    <div className="mt-3 border-t-2 border-dashed border-void/25 pt-2">
                      <p className="font-mono text-micro font-bold text-void/60 uppercase tracking-label">{C.facts}</p>
                      <ul className="mt-1 text-small text-void/80">
                        {facts.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(state.r.guardrail?.blocked || state.r.data.guardrail?.blocked) && <p className="mt-2 text-small text-void/75">{C.guard}</p>}
                </motion.div>
              )}
            </AnimatePresence>
            {state.s === 'error' && <p className="text-small text-candy">{C.error}</p>}
          </div>
        </div>
      </Panel>
      <figcaption className="mt-3 text-small text-dust">{C.notLogged}</figcaption>
    </figure>
  )
}
