import { useEffect, useRef, useState } from 'react'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { Chip } from '@/components/ui/Chip'
import { GlitchText } from '@/components/ui/GlitchText'
import { Meter } from '@/components/ui/Meter'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { DemoTag } from '@/components/ui/Stamp'
import { useMediaQuery } from '@/components/ui/hooks'
import { useSfx } from '@/engine/audio'
import { bumpPossession } from '@/state/possession'
import { getPersonality } from '@shared/personalities'
import type { Emotion, Sliders } from '@shared/schemas'
import { COPY } from '../copy'
import { HERO, POSSESS_SLUGS, demoCutout } from '../heroSpecimen'
import type { DemoCrypt } from '../useDemoCrypt'
import { useNearViewport } from '../useIntro'
import { LiveBoundary } from '../LiveBoundary'

const C = COPY.rite.possess
const DIALS: Array<keyof Sliders> = ['drama', 'sass', 'energy', 'spookiness']

/**
 * Possess exhibit: three spirits, three real demo creatures. Choosing one swaps the live creature, its catchphrase and
 * its four personality dials (the real `creature.sliders`). The WebGL stage exists only while the exhibit is near
 * the viewport (WebGL context budget, CREATURE §3).
 */
export function PossessBeat({ crypt, onChange }: { crypt: DemoCrypt; onChange?: (creatureId: string) => void }) {
  const [slug, setSlug] = useState<(typeof POSSESS_SLUGS)[number]>(POSSESS_SLUGS[0])
  const [emotion, setEmotion] = useState<Emotion | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const near = useNearViewport(stageRef, '60% 0px')
  const desktop = useMediaQuery('(min-width: 1024px)')
  const play = useSfx()
  const pair = crypt.pair(slug)

  useEffect(() => {
    if (!emotion) return
    const t = window.setTimeout(() => setEmotion(undefined), 650)
    return () => window.clearTimeout(t)
  }, [emotion])
  useEffect(() => {
    if (!near) setReady(false)
  }, [near])

  if (!pair) return null
  const { creature, product } = pair
  const persona = getPersonality(creature.personalityCardId)
  // The hero bubble above may open on the hero creature's catchphrase, so for that creature this bubble opens on a
  // different line of the same spirit (never repeated back to back down the page).
  const line =
    slug === HERO.slug
      ? (persona.catchphrases[creature.voiceConfig.language].find((c) => c !== creature.catchphrase) ?? creature.catchphrase ?? '')
      : (creature.catchphrase ?? '')
  // the caption never repeats the bubble or the catchphrase
  const caption =
    persona.tagline === line || persona.tagline === creature.catchphrase
      ? `${creature.name}, the ${persona.name}, possessing ${product.name}.`
      : `${creature.name}, the ${persona.name}: ${persona.tagline}`

  const choose = (next: (typeof POSSESS_SLUGS)[number]) => {
    if (next === slug) return
    play('cardFlip')
    play('possessionGlitch', { delaySec: 0.06, intensity: 0.6 })
    bumpPossession('personality', { demo: true }) // a showcase swap: never ticks the Judge's Path Possess rite
    setSlug(next)
    setEmotion('surprise')
    onChange?.(`demo_creature_${next}`)
  }

  return (
    <figure className="m-0">
      <Panel variant="inset" padding="none" className="overflow-hidden">
        <div role="group" aria-label={C.pick} className="flex flex-wrap gap-2 px-4 pt-4 pb-1 md:snap-x md:flex-nowrap md:overflow-x-auto md:[scrollbar-width:none]">
          {POSSESS_SLUGS.map((s) => {
            const p = crypt.pair(s)
            if (!p) return null
            return (
              <Chip key={s} pressed={s === slug} onClick={() => choose(s)} className="min-h-11 shrink-0 snap-start coarse:min-h-12">
                {getPersonality(p.creature.personalityCardId).name}
              </Chip>
            )
          })}
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_14rem] md:items-end">
          <div ref={stageRef} className="relative h-[250px] bg-[radial-gradient(ellipse_52%_60%_at_50%_58%,color-mix(in_oklab,var(--color-ecto)_14%,transparent),transparent_72%)] md:h-[460px]">
            {/* contact shadow: the spirit stands on the plinth, it does not float */}
            <div aria-hidden className="pointer-events-none absolute bottom-1 left-1/2 h-4 w-[44%] -translate-x-1/2 rounded-[50%] bg-ink/80 blur-md" />
            {near && !failed ? (
              <LiveBoundary fallback={null} onError={() => setFailed(true)}>
              <CreatureStage
                creature={creature}
                product={product}
                emotion={emotion}
                quality={desktop ? 'high' : 'low'}
                framing={{ align: 0.5, padding: 0.02 }}
                onPoke={() => play('poke')}
                onReady={() => setReady(true)}
                className="absolute! inset-0"
              />
              </LiveBoundary>
            ) : null}
            {(!near || !ready) && (
              <img src={demoCutout(slug)} alt="" className="pointer-events-none absolute inset-0 m-auto h-[94%] w-auto object-contain opacity-70" />
            )}
            {near && !ready && !failed && (
              <div className="absolute top-2 left-2">
                <RitualLoader size="sm" layout="inline" label={C.loading} />
              </div>
            )}
          </div>
          <div className="flex flex-col gap-4">
            <div role="status" aria-live="polite" className="paper rounded-sticker border-2 border-ink px-4 py-3 text-small leading-snug text-void shadow-hard">
              <span className="mb-1 flex items-center justify-between gap-2 font-mono text-micro font-bold text-void/60 uppercase tracking-label">
                {creature.name}
                <DemoTag />
              </span>
              <GlitchText text={line} className="font-medium" />
            </div>
            <div className="flex flex-col gap-3">
              {DIALS.map((d) => (
                <Meter key={d} kind="meter" size="sm" label={C.dials[d]} value={creature.sliders[d]} max={100} valueText={`${creature.sliders[d]} of 100`} tone="violet" />
              ))}
            </div>
          </div>
        </div>
      </Panel>
      <figcaption className="mt-3 text-small text-dust">
        {caption}
      </figcaption>
    </figure>
  )
}
