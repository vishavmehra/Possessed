import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { sfx } from '@/engine/audio'
import { toast } from '@/components/ui/Toaster'
import { useSecrets } from '@/state/secrets'
import { useReducedMotion } from '@/state/session'
import { startle, type Point, type StartleHandle } from './boo'
import { BOO, KONAMI, createKeyWatcher } from './secretKeys'

// the reveal (gsap + the holo card) is its own chunk: it is off the first load of every page, fetched on the code
const SecretReveal = lazy(() => import('./SecretReveal').then((m) => ({ default: m.SecretReveal })))

/** A second "boo" inside this window is ignored: one startle at a time, no stacking particles. */
const BOO_COOLDOWN_MS = 1100

/**
 * Hidden key sequences, mounted once by the AppShell. Nothing here is visible until it fires.
 *   b o o                              the nearest creature (or a ghost) jumps, bursts and squeaks
 *   up up down down left right left right b a   the secret thirteenth card turns itself over (see SecretReveal)
 * Neither ever fires while typing in a field, both work from the keyboard alone, and neither is explained in the UI.
 */
export function EasterEggs() {
  const reduced = useReducedMotion()
  const reducedRef = useRef(reduced)
  const host = useRef<HTMLDivElement>(null)
  const pointer = useRef<Point | null>(null)
  const current = useRef<StartleHandle | null>(null)
  const lastBoo = useRef(0)
  const [reveal, setReveal] = useState<{ firstTime: boolean } | null>(null)
  const revealOpen = useRef(false)
  const [said, setSaid] = useState<{ n: number; text: string }>({ n: 0, text: '' })

  useEffect(() => {
    reducedRef.current = reduced
    revealOpen.current = reveal !== null
  }, [reduced, reveal])

  const boo = useCallback(() => {
    const now = performance.now()
    if (revealOpen.current || !host.current || now - lastBoo.current < BOO_COOLDOWN_MS) return
    lastBoo.current = now
    current.current?.dispose()
    const point = pointer.current ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.55 }
    const handle = startle({ host: host.current, point, reduced: reducedRef.current })
    current.current = handle
    // a squeak and a breath of ectoplasm; the engine drops both while muted or before the first gesture
    sfx.play('poke', { pitch: 1.7, intensity: 0.8 })
    sfx.play('dissolve', { intensity: 0.4, delaySec: 0.1 })
    setSaid((s) => ({ n: s.n + 1, text: handle.target === 'creature' ? 'Boo. The nearest creature jumped.' : 'Boo. A ghost jumped.' }))
  }, [])

  const konami = useCallback(() => {
    if (revealOpen.current) return
    const firstTime = useSecrets.getState().unlockUnnamed()
    revealOpen.current = true
    setReveal({ firstTime })
  }, [])

  useEffect(() => {
    const watch = createKeyWatcher({ boo: BOO, konami: KONAMI }, (name) => (name === 'boo' ? boo() : konami()))
    // capture phase: widgets that swallow arrow keys (the personality deck) must not hide the code from us
    const onKey = (e: KeyboardEvent) => watch(e)
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointermove', onMove)
      current.current?.dispose()
    }
  }, [boo, konami])

  const close = useCallback(() => {
    const first = reveal?.firstTime
    setReveal(null)
    sfx.play('successChime', { intensity: 0.35 })
    toast(first ? 'A thirteenth card turned itself over.' : 'The Unnamed is already in your deck.', {
      description: first ? 'It waits at the end of your Possess deck.' : 'It has been counting.',
    })
  }, [reveal])

  return (
    <>
      {/* decoration layer for the boo effect: never intercepts a pointer, never read aloud */}
      <div ref={host} data-egg-host="" aria-hidden className="pointer-events-none fixed inset-0 z-(--z-hud) overflow-hidden" />
      <div role="status" aria-live="polite" data-egg-status="" className="sr-only">
        <span key={said.n}>{said.text}</span>
      </div>
      {reveal &&
        createPortal(
          <Suspense fallback={null}>
            <SecretReveal firstTime={reveal.firstTime} onDone={close} />
          </Suspense>,
          document.body,
        )}
    </>
  )
}
