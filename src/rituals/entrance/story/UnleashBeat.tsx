import { useState } from 'react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { KineticTitle } from '@/components/ui/KineticTitle'
import { DemoTag } from '@/components/ui/Stamp'
import { useSfx } from '@/engine/audio'
import { COPY, SAMPLE_HOOKS, type HookStyle } from '../copy'
import { UNLEASH_SLUG } from '../heroSpecimen'
import type { DemoCrypt } from '../useDemoCrypt'

const C = COPY.rite.unleash
const HOOKS: Array<{ id: HookStyle; label: string }> = [
  { id: 'question', label: 'Question' },
  { id: 'shock', label: 'Shock' },
  { id: 'joke', label: 'Joke' },
]

/**
 * Unleash exhibit: a 9:16 reel frame with the living creature and kinetic captions. The captions are authored samples
 * (labelled as such); the real ritual writes them from the product's facts.
 */
export function UnleashBeat({ crypt }: { crypt: DemoCrypt }) {
  const [hook, setHook] = useState<HookStyle>('question')
  const play = useSfx()
  const pair = crypt.pair(UNLEASH_SLUG)
  if (!pair) return null

  return (
    <figure className="m-0 flex flex-col items-center gap-5 md:flex-row md:items-end md:justify-start md:gap-8">
      <div className="reel-frame relative aspect-[9/16] h-[560px] max-h-[74dvh] shrink-0 overflow-hidden rounded-card border-[3px] border-bone shadow-hard-violet">
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-3 font-mono text-micro text-bone/80 uppercase tracking-label">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-blood" />
            {C.format}
          </span>
          <span>9:16</span>
        </div>
        <div className="absolute -inset-x-[10%] top-[5%] bottom-[30%]">
          <CreatureThumb creature={pair.creature} product={pair.product} className="h-full w-full" />
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[36%] px-4 pt-3 pb-5">
          <KineticTitle
            as="p"
            size="title"
            text={SAMPLE_HOOKS[hook]}
            replayKey={hook}
            stagger={22}
            className="text-[1.3rem] leading-[1.12] text-bone uppercase [text-shadow:2px_2px_0_var(--color-ink)]"
          />
        </div>
        <div role="group" aria-label={C.hookLabel} className="absolute inset-x-3 bottom-3 flex flex-wrap gap-2">
          {HOOKS.map((h) => (
            <Chip
              key={h.id}
              pressed={h.id === hook}
              onClick={() => {
                if (h.id === hook) return
                play('uiPress')
                setHook(h.id)
              }}
              className="min-h-11"
            >
              {h.label}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex w-full max-w-[16rem] flex-col gap-4 pb-2">
        <figcaption className="flex items-start gap-3 text-small text-dust">
          <DemoTag className="shrink-0" />
          {C.sample}
        </figcaption>
      </div>
    </figure>
  )
}
