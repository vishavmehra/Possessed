import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { RotateCcw } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { useSfx } from '@/engine/audio'
import { useReducedMotion } from '@/state/session'
import { COPY } from '../copy'
import { SUMMON_SPECIMEN as S } from '../heroSpecimen'

const C = COPY.rite.summon
const RING = 2 * Math.PI * 46

/**
 * Summon exhibit: a replay of a finished summoning on a demo can, not the hero bottle (cut out in advance, and it says so).
 * The rest frame is the END state (cutout lifted off its photo); the GSAP timeline plays once on first view and on Replay.
 */
export function SummonBeat() {
  const scope = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const play = useSfx()
  const [step, setStep] = useState(2)
  const [running, setRunning] = useState(false)
  const [missing, setMissing] = useState(false)
  const played = useRef(false)
  const tl = useRef<gsap.core.Timeline | null>(null)

  const { contextSafe } = useGSAP({ scope })

  const run = contextSafe(() => {
    if (reduced) {
      setStep(2)
      return
    }
    tl.current?.kill()
    const q = gsap.utils.selector(scope)
    const t = gsap.timeline({
      onComplete: () => {
        setRunning(false)
        tl.current = null
      },
    })
    setRunning(true)
    setStep(0)
    t.set(q('[data-ring]'), { strokeDashoffset: RING })
    t.set(q('[data-ring-runes]'), { opacity: 0, rotate: -40, transformOrigin: '50% 50%' })
    t.set(q('[data-cutout]'), { y: 0, scale: 1 })
    t.set(q('[data-lift-shadow]'), { opacity: 0, scaleX: 0.6 })
    t.set(q('[data-hole]'), { opacity: 0 })
    t.set(q('[data-smoke]'), { scale: 0.4, opacity: 0 })
    t.set(q('[data-scan]'), { top: '0%', opacity: 0 })
    t.call(() => play('summonWhoosh'), [], 0)
    t.to(q('[data-ring]'), { strokeDashoffset: 0, duration: 1.1, ease: 'power2.inOut' }, 0)
    t.to(q('[data-ring-runes]'), { opacity: 1, rotate: 0, duration: 1.3, ease: 'expo.out' }, 0.2)
    t.to(q('[data-scan]'), { opacity: 1, duration: 0.15 }, 0.25)
    t.to(q('[data-scan]'), { top: '100%', duration: 1.05, ease: 'power1.inOut' }, 0.25)
    t.to(q('[data-scan]'), { opacity: 0, duration: 0.2 }, 1.2)
    t.call(() => play('scanPing', { pitch: 0.9 }), [], 0.45)
    t.call(() => setStep(1), [], 0.5)
    t.call(() => play('scanPing', { pitch: 1.15 }), [], 0.85)
    t.addLabel('lift', 1.3)
    t.call(() => play('liftOff'), [], 'lift')
    t.to(q('[data-hole]'), { opacity: 1, duration: 0.25 }, 'lift')
    t.to(
      q('[data-cutout]'),
      { y: -34, scale: 1.06, duration: 0.8, ease: 'back.out(1.6)' },
      'lift',
    )
    t.to(q('[data-lift-shadow]'), { opacity: 1, scaleX: 1, duration: 0.8, ease: 'expo.out' }, 'lift')
    t.to(q('[data-smoke]'), { opacity: 0.85, scale: 1.2, duration: 0.5, stagger: 0.06, ease: 'power2.out' }, 'lift+=0.05')
    t.to(q('[data-smoke]'), { opacity: 0, scale: 1.8, y: -30, duration: 0.8, stagger: 0.06, ease: 'power1.in' }, 'lift+=0.55')
    t.call(() => play('dissolve'), [], 'lift+=0.4')
    t.call(() => setStep(2), [], 'lift+=0.7')
    tl.current = t
  })

  // plays once, the first time the exhibit is properly in view
  useEffect(() => {
    const el = scope.current
    if (!el || reduced || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !played.current) {
          played.current = true
          run()
          io.disconnect()
        }
      },
      { threshold: 0.55 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [reduced, run])

  return (
    <figure className="m-0">
      <Panel variant="inset" padding="none" className="relative min-h-[420px] overflow-hidden">
        <div ref={scope} className="absolute inset-x-0 top-10 bottom-14 md:inset-0">
          {/* the "photo" the specimen is lifted out of */}
          <div className="summon-photo absolute top-[9%] left-1/2 h-[78%] w-[62%] max-w-[22rem] -translate-x-1/2 -rotate-2 rounded-stamp border-[6px] border-b-[22px] border-bone/90 shadow-hard-lg">
            <div data-hole className="summon-hole absolute bottom-[8%] left-1/2 h-[80%] w-[48%] -translate-x-1/2" style={{ maskImage: `url(${S.cutout})`, WebkitMaskImage: `url(${S.cutout})` }} />
            <span data-scan aria-hidden className="summon-scan absolute right-0 left-0 h-10 -translate-y-full opacity-0" />
          </div>
          {/* ritual ring */}
          <svg aria-hidden viewBox="0 0 100 100" className="absolute top-1/2 left-1/2 h-[88%] -translate-x-1/2 -translate-y-1/2 overflow-visible">
            <circle data-ring cx="50" cy="50" r="46" fill="none" stroke="var(--color-violet)" strokeWidth="0.8" strokeDasharray={RING} strokeDashoffset={0} transform="rotate(-90 50 50)" />
            <circle data-ring-runes cx="50" cy="50" r="42.5" fill="none" stroke="var(--color-violet)" strokeOpacity="0.55" strokeWidth="2.4" strokeDasharray="0.6 4.2" />
          </svg>
          {/* smoke */}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={i}
              data-smoke
              aria-hidden
              className="summon-smoke"
              style={{ left: `${30 + (i % 3) * 14}%`, bottom: `${10 + Math.floor(i / 3) * 12}%`, width: '22%', aspectRatio: '1' }}
            />
          ))}
          {/* the lifted cutout (rest = end state) */}
          {!missing ? (
            <>
            <span data-lift-shadow aria-hidden className="absolute bottom-[16.5%] left-1/2 h-[5%] w-[24%] -translate-x-1/2 rounded-full bg-violet/55 blur-md" />
            <div className="pointer-events-none absolute inset-x-0 bottom-[19%] flex h-[63%] justify-center">
              <img
                data-cutout
                src={S.cutout}
                width={S.size.w}
                height={S.size.h}
                alt={`${S.name}, the ${S.productName}, cut out of its photo`}
                loading="lazy"
                onError={() => setMissing(true)}
                className="h-full w-auto max-w-none"
                style={{ transform: 'translateY(-34px) scale(1.06)' }}
              />
            </div>
            </>
          ) : (
            <p role="status" className="absolute inset-x-6 bottom-1/3 text-center text-small text-candy">
              {C.imageMissing}
            </p>
          )}
        </div>
        <p role="status" className="absolute top-4 left-4 font-mono text-label text-ash uppercase tracking-label">
          {C.steps[step]}
        </p>
        <div className="absolute right-4 bottom-4">
          <StickerButton
            variant="secondary"
            size="sm"
            sound={false}
            onClick={run}
            disabled={running}
            disabledReason={C.replayBusy}
            className="min-h-11"
            icon={<RotateCcw aria-hidden className="size-4" strokeWidth={1.75} />}
          >
            {C.replay}
          </StickerButton>
        </div>
      </Panel>
      <figcaption className="mt-3 flex items-start gap-3 text-small text-dust">
        <DemoTag className="shrink-0" />
        {C.caption}
      </figcaption>
    </figure>
  )
}
