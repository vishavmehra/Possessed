import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import type { MidnightMsg } from '@shared/arena/protocol'
import { VisuallyHidden } from '@/components/ui/VisuallyHidden'
import { useMidnight, useReducedMotion } from '@/state/session'

/**
 * Midnight Strike, the part you see. While `strike` is set the whole screen is Cursed:
 *
 *   1. the palette flips: <html data-theme="midnight"> for the length of the strike, then back to whatever the session
 *      says (Midnight Mode on or off). This flip is the cue under reduced motion and on a phone with no vibration motor;
 *   2. a blood vignette and a plate low on the screen that says what happened (never colour alone; low so it never covers a\n *      creature or a vote button), in a portal so the page shake on <main>
 *      cannot re-parent it. With motion on, the plate stutters and the vignette flickers; with reduced motion both hold still.
 *
 * It owns nothing but this. The scheduling (same server time on every phone) is in useMidnightStrike.
 */
export function MidnightVeil({ strike }: { strike: MidnightMsg | null }) {
  const reduced = useReducedMotion()
  const sessionMidnight = useMidnight()
  const sessionRef = useRef(sessionMidnight)
  sessionRef.current = sessionMidnight

  useEffect(() => {
    if (!strike) return
    const html = document.documentElement
    html.dataset.theme = 'midnight'
    return () => {
      html.dataset.theme = sessionRef.current ? 'midnight' : 'default'
    }
  }, [strike])

  return (
    <>
      <VisuallyHidden>
        <span role="status" aria-live="polite">
          {strike ? 'Midnight strikes. Every screen in the arena turns cursed for one second.' : ''}
        </span>
      </VisuallyHidden>
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {strike && (
              <motion.div
                key={strike.n}
                aria-hidden
                data-midnight-strike=""
                className="pointer-events-none fixed inset-0 z-(--z-cinematic) flex items-end justify-center pb-[calc(var(--shell-inset-bottom)+3.5rem)]"
                style={{
                  background:
                    'radial-gradient(120% 95% at 50% 50%, color-mix(in oklab, var(--color-blood) 14%, transparent) 28%, color-mix(in oklab, var(--color-blood) 62%, transparent) 100%)',
                }}
                initial={{ opacity: reduced ? 1 : 0 }}
                animate={{ opacity: reduced ? 1 : [0, 1, 0.5, 1, 0.72, 0.95], transition: { duration: reduced ? 0 : strike.durationMs / 1000, ease: 'linear' } }}
                exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.18 } }}
              >
                <motion.p
                  className="mx-4 rounded-sticker border-[3px] border-blood bg-void px-5 py-2 text-center font-display text-title uppercase text-bone shadow-hard"
                  animate={reduced ? undefined : { x: [0, -7, 5, -3, 2, 0], rotate: [-1.5, 1, -2, 0.5, -1, -1.5] }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                >
                  Midnight
                </motion.p>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  )
}
