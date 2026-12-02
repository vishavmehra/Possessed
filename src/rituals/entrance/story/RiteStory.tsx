/**
 * The rite (lazy chunk): five rituals as five LIVE exhibits in ritual order, an in-page rail, and the closing band.
 * Nothing here is a feature list: every exhibit runs a real engine or is labelled as a sample.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { useReducedMotion } from '@/state/session'
import { COPY } from '../copy'
import { HERO } from '../heroSpecimen'
import { useDemoCrypt } from '../useDemoCrypt'
import { BeatFrame, type RitualId } from './BeatFrame'
import { BusinessBand } from './BusinessBand'
import { FinalBand } from './FinalBand'
import { HauntBeat } from './HauntBeat'
import { PossessBeat } from './PossessBeat'
import { ReelShelf } from './ReelShelf'
import { RiteRail } from './RiteRail'
import { StitchBeat } from './StitchBeat'
import { SummonBeat } from './SummonBeat'
import { UnleashBeat } from './UnleashBeat'
import './story.css'

export default function RiteStory() {
  const demo = useDemoCrypt()
  const crypt = demo.status === 'ready' ? demo.crypt : null
  const reduced = useReducedMotion()
  const [active, setActive] = useState<RitualId | null>(null)
  const [possessId, setPossessId] = useState<string>(HERO.creatureId)
  const sections = useRef(new Map<RitualId, HTMLElement>())

  // aria-current follows the beat crossing the middle band of the viewport. Over the intro or the final band no beat
  // intersects, so nothing is current (the last numeral does not stay lit over the closer).
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const inBand = new Set<RitualId>()
    const io = new IntersectionObserver(
      (entries) => {
        let entered: RitualId | null = null
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.ritual as RitualId
          if (e.isIntersecting) {
            inBand.add(id)
            entered = id
          } else inBand.delete(id)
        }
        if (entered) setActive(entered)
        else if (inBand.size === 0) setActive(null)
        else setActive((a) => (a && inBand.has(a) ? a : ([...inBand][0] ?? null)))
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )
    sections.current.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [crypt])

  const jump = useCallback(
    (id: RitualId) => {
      const el = sections.current.get(id)
      if (!el) return
      setActive(id)
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
      document.getElementById(`rite-${id}-title`)?.focus({ preventScroll: true })
    },
    [reduced],
  )

  const ref = (id: RitualId) => (el: HTMLElement | null) => {
    if (el) sections.current.set(id, el)
    else sections.current.delete(id)
  }

  const R = COPY.rite
  return (
    <div className="relative px-(--gutter) lg:grid lg:grid-cols-[9rem_minmax(0,1fr)] lg:gap-6 xl:gap-10">
      <RiteRail active={active} onJump={jump} />
      <div className="min-w-0 lg:pr-4 xl:pr-10">
        <p data-silk-anchor className="max-w-[44ch] pt-10 text-lead text-ash md:pt-16">
          {COPY.riteIntro}
        </p>
        {!crypt ? (
          <div className="py-24">
            {demo.status === 'error' ? (
              <p role="status" className="text-small text-candy">
                {COPY.demoError}
              </p>
            ) : (
              <RitualLoader label={COPY.demoLoading} />
            )}
          </div>
        ) : (
          <>
            <BeatFrame id="summon" title={R.summon.title} lead={R.summon.lead} fact={R.summon.fact} link={R.summon.link} to="/summon" sectionRef={ref('summon')}>
              <SummonBeat />
            </BeatFrame>
            <BeatFrame id="possess" flip center title={R.possess.title} lead={R.possess.lead} fact={R.possess.fact} link={R.possess.link} to={`/possess/${possessId}`} sectionRef={ref('possess')}>
              <PossessBeat crypt={crypt} onChange={setPossessId} />
            </BeatFrame>
            <BeatFrame id="stitch" wide title={R.stitch.title} lead={R.stitch.lead} fact={R.stitch.fact} link={R.stitch.link} to="/stitch" sectionRef={ref('stitch')}>
              <StitchBeat crypt={crypt} />
            </BeatFrame>
            <BeatFrame id="unleash" flip center title={R.unleash.title} lead={R.unleash.lead} fact={R.unleash.fact} link={R.unleash.link} to="/unleash" sectionRef={ref('unleash')} footer={<ReelShelf />}>
              <UnleashBeat crypt={crypt} />
            </BeatFrame>
            <BeatFrame id="haunt" title={R.haunt.title} lead={R.haunt.lead} fact={R.haunt.fact} link={R.haunt.link} to={`/haunt/${HERO.creatureId}`} sectionRef={ref('haunt')}>
              <HauntBeat crypt={crypt} />
            </BeatFrame>
            <BusinessBand crypt={crypt} />
          </>
        )}
        <FinalBand crypt={crypt} />
      </div>
    </div>
  )
}
