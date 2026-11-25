/**
 * F07 lift-off: one paused GSAP timeline over the photo/cutout wrappers and the puff + burst FX handles.
 * The cutout lands exactly over the product (same pixels, so the cut is seamless). It crouches (squash), the photo and
 * its brackets dissolve away, the specimen tears free and rises ~9 % of its height (stretch), smoke puffs, motes burst,
 * then it flies (FLIP) into the centre of the circle and lands with a small squash. 2.2 s.
 * The playhead follows the wall clock, so GSAP lag smoothing on a struggling device can never stretch it.
 * Reduced motion: 0.2 s cross-fade, short smoke fade, no motes, no translate. Esc / Skip jump to the end.
 */
import { useEffect, useRef, type RefObject } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import type { EctoHandle, FxHandle } from '@/components/fx3d'
import type { PlayFn } from '@/engine/audio'
import { flipFrom, type Rect } from '../lib/geometry'

gsap.registerPlugin(useGSAP)

/** timeline beats in seconds (docs/_screens/summon.md A1-A6) */
export const LIFT_BEATS = { crouch: 0.15, rise: 0.35, smoke: 0.4, burst: 1.0, settle: 1.1, land: 1.8, end: 2.2 } as const
export const LIFT_REDUCED_S = 0.2
/** how far the specimen tears up off the photo, as a fraction of its height on the photo */
export const LIFT_RISE = 0.09

export interface LiftOffArgs {
  active: boolean
  photo: RefObject<HTMLElement | null>
  cutout: RefObject<HTMLElement | null>
  /** where the product sits on the photo, and where the specimen ends up (both in stage pixels) */
  from: Rect | null
  to: Rect | null
  puff: RefObject<FxHandle | null>
  ecto: RefObject<EctoHandle | null>
  reduced: boolean
  play: PlayFn
  onDone: () => void
}


export function useLiftOff({ active, photo, cutout, from, to, puff, ecto, reduced, play, onDone }: LiftOffArgs) {
  const finishRef = useRef<(() => void) | null>(null)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useGSAP(
    () => {
      if (!active) return
      const cut = cutout.current
      if (!cut || !from || !to) {
        doneRef.current()
        return
      }
      const p = photo.current
      const fx = { puff: puff.current, ecto: ecto.current }
      const tl = gsap.timeline({ paused: true })

      if (reduced) {
        tl.fromTo(cut, { opacity: 0 }, { opacity: 1, duration: LIFT_REDUCED_S, ease: 'none' }, 0)
        if (p) tl.to(p, { opacity: 0, duration: LIFT_REDUCED_S, ease: 'none' }, 0)
        if (fx.puff) tl.fromTo(fx.puff, { progress: 0 }, { progress: 1, duration: LIFT_REDUCED_S, ease: 'none' }, 0).set(fx.puff, { progress: 0 }, LIFT_REDUCED_S)
      } else {
        const b = LIFT_BEATS
        const f = flipFrom(from, to)
        const rise = from.h * LIFT_RISE
        tl.set(cut, { x: f.x, y: f.y, scaleX: f.s, scaleY: f.s, opacity: 1, transformOrigin: '50% 100%' }, 0)
        // freeze: the photo drains of life, then dissolves away with its brackets and mask
        if (p) tl.to(p, { filter: 'saturate(0.4) brightness(0.8)', duration: 0.2, ease: 'none' }, 0)
        if (p) tl.to(p, { opacity: 0, duration: b.burst - b.crouch, ease: 'power1.in' }, b.crouch)
        // crouch (anticipation), then tear free and rise with a stretch
        tl.to(cut, { scaleX: f.s * 1.04, scaleY: f.s * 0.95, duration: b.rise - b.crouch, ease: 'power2.out' }, b.crouch)
        tl.to(cut, { y: f.y - rise, scaleX: f.s * 0.98, scaleY: f.s * 1.05, duration: b.settle - b.rise, ease: 'back.out(1.6)' }, b.rise)
        tl.call(() => void play('liftOff'), [], b.smoke)
        if (fx.puff) tl.fromTo(fx.puff, { progress: 0 }, { progress: 1, duration: b.end - b.smoke - 0.05, ease: 'none', immediateRender: false }, b.smoke)
        tl.call(() => void play('dissolve', { intensity: 0.6 }), [], b.burst)
        if (fx.ecto) tl.fromTo(fx.ecto, { progress: 0 }, { progress: 1, duration: b.end - b.burst, ease: 'none', immediateRender: false }, b.burst)
        // fly into the circle, land with a small squash, settle at rest
        tl.to(cut, { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: b.land - b.settle, ease: 'power3.inOut' }, b.settle)
        tl.to(cut, { scaleX: 1.03, scaleY: 0.96, duration: 0.1, ease: 'power2.out' }, b.land)
        tl.to(cut, { scaleX: 1, scaleY: 1, duration: 0.3, ease: 'back.out(2)' }, b.land + 0.1)
        // spent effects go back to rest (hidden at progress 0, never unmounted)
        if (fx.puff) tl.set(fx.puff, { progress: 0 }, b.end)
        if (fx.ecto) tl.set(fx.ecto, { progress: 0 }, b.end)
      }

      const total = Math.max(tl.duration(), reduced ? LIFT_REDUCED_S : LIFT_BEATS.end)
      const t0 = performance.now()
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        gsap.ticker.remove(tick)
        tl.progress(1)
        finishRef.current = null
        doneRef.current()
      }
      // wall-clock playhead: callbacks between frames still fire because time() renders every crossed position
      function tick() {
        const t = (performance.now() - t0) / 1000
        if (t >= total) finish()
        else tl.time(t)
      }
      finishRef.current = finish
      gsap.ticker.add(tick)
      // a slow GPU frame cadence must not hold the user past the end: a plain timer finishes on time
      const guard = window.setTimeout(finish, total * 1000 + 30)
      return () => {
        window.clearTimeout(guard)
        gsap.ticker.remove(tick)
        finishRef.current = null
        tl.kill()
      }
    },
    { dependencies: [active] },
  )

  // Esc skips the cinematic (never traps the user in it)
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finishRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  return { skip: () => (finishRef.current ? finishRef.current() : doneRef.current()) }
}
