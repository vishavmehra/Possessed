import { useEffect, useRef, useState } from 'react'
import { SECRET_CARD } from '@shared/personalities'
import type { Language } from '@shared/schemas'
import { useReducedMotion } from '@/state/session'
import { useSecrets } from '@/state/secrets'
import { cn } from '@/lib/utils'
import { PersonalityCard } from './PersonalityCard'

/**
 * The thirteenth card, at the end of the Possess deck once the hidden sequence has unlocked it. It is a keepsake, not a
 * spirit: pressing it never changes the creature (the creature schema only knows the twelve), it only murmurs.
 * The first time it scrolls into view it plays its own hidden-card reveal (turns over from edge-on out of the dark).
 */
export function SecretCardSlot({ language, layout }: { language: Language; layout: 'rail' | 'carousel' }) {
  const reduced = useReducedMotion()
  const seen = useSecrets((s) => s.unnamedSeen)
  const markSeen = useSecrets((s) => s.markUnnamedSeen)
  const wrap = useRef<HTMLDivElement>(null)
  const next = useRef(0)
  const [line, setLine] = useState('')

  useEffect(() => {
    const el = wrap.current
    if (seen || !el) return
    if (typeof IntersectionObserver === 'undefined') {
      markSeen()
      return
    }
    let anim: Animation | null = null
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        io.disconnect()
        anim = reduced
          ? el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' })
          : el.animate(
              [
                { transform: 'perspective(900px) rotateY(-96deg) scale(0.92)', filter: 'brightness(0.15)', opacity: 0 },
                { transform: 'perspective(900px) rotateY(-96deg) scale(0.92)', filter: 'brightness(0.15)', opacity: 1, offset: 0.12 },
                { transform: 'perspective(900px) rotateY(8deg) scale(1.04)', filter: 'brightness(1.7)', offset: 0.7 },
                { transform: 'perspective(900px) rotateY(0deg) scale(1)', filter: 'brightness(1)' },
              ],
              { duration: 1100, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            )
        // the flag flips only once the reveal has played out (a cancelled run, e.g. leaving the page, stays unseen)
        anim.finished.then(markSeen, () => undefined)
      },
      { threshold: 0.6 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      anim?.cancel()
    }
  }, [seen, markSeen, reduced])

  const whisper = () => {
    const lines = SECRET_CARD.whispers[language]
    setLine(lines[next.current % lines.length])
    next.current += 1
  }

  return (
    <div ref={wrap} data-deck-card="" data-secret-card="" className={cn('relative shrink-0 snap-start', layout === 'carousel' && 'w-[min(15rem,62vw)]')}>
      <PersonalityCard personality={SECRET_CARD} cursed index={13} labels={{ tag: 'Unlisted', stamp: 'No name' }} onPress={whisper} className="max-w-none" />
      <p className="mt-2 font-mono text-label uppercase text-dust">Cannot be chosen. It does the choosing.</p>
      <p role="status" aria-live="polite" className="mt-1 min-h-[2.75rem] text-small text-ash italic">
        {line}
      </p>
    </div>
  )
}
