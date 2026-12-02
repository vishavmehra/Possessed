import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { SECRET_CARD } from '@shared/personalities'
import { PersonalityCard } from '@/cards/PersonalityCard'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { sfx } from '@/engine/audio'
import { useReducedMotion } from '@/state/session'

gsap.registerPlugin(useGSAP)

/**
 * The hidden-card reveal. A sealed card rises out of the dark, the wax seal cracks, the card turns itself over and
 * "No. 13" is stamped on it. ~2.7 s, skippable (Esc, or the Skip button), focus returns to where it was.
 * Reduced motion: the face-up card fades in, nothing moves. Sounds ride the engine (mute respected).
 */
export function SecretReveal({ firstTime, onDone }: { firstTime: boolean; onDone: () => void }) {
  const reduced = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [landed, setLanded] = useState(false)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])

  // modal behaviour: focus the one button, keep Tab on it, Esc closes, give focus back afterwards
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    button.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        done.current()
      } else if (e.key === 'Tab') {
        e.preventDefault()
        button.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (before && document.contains(before)) before.focus({ preventScroll: true })
    }
  }, [])

  useGSAP(
    () => {
      const q = gsap.utils.selector(root)
      if (reduced) {
        gsap.set(q('[data-flip]'), { rotateY: 180 })
        gsap.fromTo(q('[data-stage]'), { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'power1.out' })
        gsap.set(q('[data-seal]'), { autoAlpha: 0 })
        gsap.set(q('[data-stamp]'), { opacity: 1, rotate: -8 })
        sfx.play('holoShimmer', { intensity: 0.5 })
        setLanded(true)
        return
      }
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
      tl.fromTo(q('[data-scrim]'), { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'power1.out' }, 0)
        .fromTo(q('[data-stage]'), { y: 90, scale: 0.8, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.75, ease: 'expo.out' }, 0.1)
        .call(() => void sfx.play('midnightBell', { intensity: 0.55 }), [], 0.2)
        .to(q('[data-stage]'), { x: 4, duration: 0.05, repeat: 9, yoyo: true, ease: 'none' }, 1.0)
        .call(() => void sfx.play('possessionGlitch', { intensity: 0.4 }), [], 1.05)
        .to(q('[data-seal]'), { scale: 1.5, autoAlpha: 0, duration: 0.35, ease: 'power2.in' }, 1.5)
        .to(q('[data-flip]'), { rotateY: 180, duration: 0.95, ease: 'power3.inOut' }, 1.55)
        .call(() => void sfx.play('holoShimmer', { intensity: 0.8 }), [], 1.9)
        .fromTo(q('[data-flash]'), { opacity: 0.5 }, { opacity: 0, duration: 0.6, ease: 'power1.out' }, 2.35)
        .fromTo(q('[data-stamp]'), { scale: 2.6, rotate: -20, opacity: 0 }, { scale: 1, rotate: -8, opacity: 1, duration: 0.3, ease: 'back.out(2.2)' }, 2.5)
        .call(() => setLanded(true), [], 2.7)
    },
    { scope: root, dependencies: [reduced] },
  )

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="A hidden card has turned itself over"
      className="fixed inset-0 z-(--z-cinematic) grid place-items-center overflow-y-auto p-6"
    >
      <div
        data-scrim
        aria-hidden
        onClick={() => landed && done.current()}
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 50% at 50% 45%, color-mix(in oklab, var(--color-blood) 24%, transparent), transparent 72%), color-mix(in oklab, var(--color-void) 96%, transparent)',
        }}
      />
      <div className="relative flex flex-col items-center gap-6">
        <p className="font-mono text-label uppercase tracking-label text-ash">{firstTime ? 'A card nobody filed' : 'It remembers you'}</p>

        <div data-stage className="relative aspect-[5/7] w-[min(62vw,17rem)] [perspective:1100px]">
          <div data-flip className="absolute inset-0 [transform-style:preserve-3d]">
            <div data-front className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">
              <PersonalityCard personality={SECRET_CARD} cursed index={13} labels={{ tag: 'Unlisted', stamp: 'No name' }} sound={false} className="max-w-none" />
            </div>
            <CardBack />
          </div>
          <div data-flash aria-hidden className="pointer-events-none absolute -inset-6 rounded-card opacity-0" style={{ background: 'radial-gradient(closest-side, var(--color-bone), transparent)' }} />
          <Stamp data-stamp tone="bone" size="md" rotate={-8} className="absolute -right-3 -bottom-3 z-10 opacity-0">
            No. 13
          </Stamp>
        </div>

        <div className="flex max-w-80 flex-col items-center gap-4 text-center">
          <p className="text-body text-ash">
            {firstTime ? 'It slipped into the back of your Possess deck. It cannot be chosen. It does the choosing.' : 'Already in your deck. It was watching.'}
          </p>
          <StickerButton ref={button} variant={landed ? 'primary' : 'ghost'} size="md" onClick={() => done.current()}>
            {landed ? 'Take it' : 'Skip'}
          </StickerButton>
        </div>
      </div>
    </div>
  )
}

/** The card face-down: void stock, bone edge, violet rings, a scratched-out mark and a blood wax seal. */
function CardBack() {
  return (
    <div
      data-back
      aria-hidden
      className="absolute inset-0 grid place-items-center overflow-hidden rounded-card border-[3px] border-bone bg-void [backface-visibility:hidden]"
      style={{ boxShadow: '6px 6px 0 0 var(--color-ink)' }}
    >
      <svg viewBox="0 0 200 280" className="absolute inset-0 size-full" fill="none" stroke="var(--color-violet)" strokeWidth="1.4" opacity="0.7">
        {[24, 44, 64, 84, 104].map((r) => (
          <circle key={r} cx="100" cy="140" r={r} strokeDasharray={r % 40 === 0 ? '2 6' : undefined} />
        ))}
        <path d="M100 36v208M8 140h184" opacity="0.5" />
        <path d="M44 62 156 218" stroke="var(--color-blood)" strokeWidth="3" strokeLinecap="round" />
        <path d="M156 62 44 218" stroke="var(--color-blood)" strokeWidth="1.2" strokeLinecap="round" opacity="0.5" />
      </svg>
      <span data-seal className="relative grid size-16 place-items-center rounded-full border-[3px] border-ink bg-blood shadow-[3px_3px_0_0_var(--color-bone)]">
        <span className="size-7 rounded-full border-2 border-ink/70" />
      </span>
      <span className="absolute bottom-3 font-mono text-micro uppercase tracking-label text-dust">Sealed</span>
    </div>
  )
}
