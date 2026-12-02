/**
 * The Exorcism Ritual overlay (F43): ONE GSAP timeline from the press to the last fade, no lead-in.
 *
 * Layers, bottom to top (all at --z-cinematic, portalled to the body):
 *   1. the stage container (RiteStageBridge.el): opaque void veil that the timeline fades in on press and out at the
 *      end; the lazy 3D stage (ExorcismStage3D) lives in it, already compiled while the confirm dialog was open;
 *   2. this component: the 2D salt ring (saltRing2d, drawn from the same camera as the 3D SaltCircle), the LIVING
 *      creature (CreatureThumb) pinned over the ring centre, the plea slip, Skip.
 * The 2D layer is the whole ritual from the first frame (sound + first motion on the press), the 3D layer joins when it has
 * drawn real frames: the ring grows its grain (cross-fade, same geometry), and at the seal the creature canvas becomes
 * the dissolve plane (same rectangle, same pixels) and burns into ectoplasm. If 3D never joins (reduced motion, no WebGL, or
 * it has not compiled 0.35 s after the press: a cold chunk or a slow GPU) the 2D creature burns away with a CSS mask instead;
 * same timeline, same captions. A stage that compiles mid-ritual is never waited for: that compile froze the rite for a second.
 *
 * Beats (normal motion, from the press): veil 0.16 s, salt pours 1.6 s (clockwise, then the inner line), the creature wakes
 * startled and pleads in its own words while it trembles, seal flares and glitches, vaporise 1.9 s, handover (the page behind
 * the veil changes while the scene holds, never at the press), last fade; about 5.1 s plus the hold.
 * Reduced motion: calm timeline (about 3.2 s), the ring fades in whole, no shake, no particles, no WebGL: the creature fades.
 * Portal, never traps: "Skip the ritual" never fades before the end, is focused from mount, Escape skips from mount.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import gsap from 'gsap'
import type { Creature, Product } from '@shared/schemas'
import { hashString } from '@shared/personalities'
import { useSfx } from '@/engine/audio'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { createExorcismSequence, createFxProxy, createPostProxy } from '@/components/fx3d/sequences'
import { StickerButton } from '@/components/ui/StickerButton'
import { useReducedMotion } from '@/state/session'
import { currentPalette } from '@/styles/tokens'
import { cn } from '@/lib/utils'
import { burnAt } from './dissolve'
import { pleaFor, type ExorciseMode } from './exorciseSession'
import { alphaBounds, canvasAspectFor, guessQuad, localToRect, quadForFootprint, type Footprint, type RiteLayout } from './riteLayout'
import { createSaltRing } from './saltRing2d'
import type { RiteStageBridge } from './riteStage'

export interface ExorcismRiteProps {
  creature: Creature
  product: Product | null
  mode: ExorciseMode
  /** the one camera/geometry shared with the 3D stage */
  layout: RiteLayout
  /** the 3D layer's seam; its container is also the rite's void veil */
  stage: RiteStageBridge
  /** the scene holds its breath: change the page behind the veil now; the rite resumes once the page has settled */
  onHandover: () => void
  onDone: () => void
}

/** Seconds the plea is held between pouring the salt and the seal (the FX default is 1.6). */
const PLEA_HOLD_S = 1.1
const POUR_S = 1.6
/** A 3D stage that has not compiled this many seconds after the press is dropped for this rite (see RiteStageBridge.abandon). */
const JOIN_DEADLINE_S = 0.35
const FULL_FOOTPRINT: Footprint = { x0: 0, y0: 0, x1: 1, y1: 1 }

/** Resolves once the main thread has been calm for a few frames (a freshly mounted page is done), or after maxMs. */
function settle(minMs = 120, maxMs = 1500): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now()
    let last = start
    let calm = 0
    const done = () => resolve()
    window.setTimeout(done, maxMs) // rAF stops in a background tab
    const step = (now: number) => {
      calm = now - last < 34 ? calm + 1 : 0
      last = now
      if (now - start >= minMs && calm >= 3) return done()
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
}

const mark = (name: string) => {
  try {
    performance.mark(`exorcism:${name}`)
  } catch {
    /* User Timing unavailable */
  }
}

export function ExorcismRite({ creature, product, mode, layout, stage, onHandover, onDone }: ExorcismRiteProps) {
  const reduced = useReducedMotion()
  const play = useSfx()
  const plea = pleaFor(creature, mode)
  const lang = creature.voiceConfig.language === 'hi' ? 'hi' : undefined
  const [webgl] = useState(() => hasWebGL())
  const [phase, setPhase] = useState<0 | 1 | 2>(0)
  const [poke, setPoke] = useState(0)
  const [fp, setFp] = useState<Footprint | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const skipWrap = useRef<HTMLDivElement>(null)
  const slip = useRef<HTMLElement>(null)
  const ringCanvas = useRef<HTMLCanvasElement>(null)
  const subject = useRef<HTMLDivElement>(null)
  const skipRef = useRef<HTMLButtonElement>(null)
  const tl = useRef<gsap.core.Timeline | null>(null)
  const finished = useRef(false)

  // The one source of truth for what is on screen: world geometry from the shared camera, then the creature canvas
  // placed on the ring centre (measured once the living creature has drawn), then the 2D ring.
  const nominal = layout.billboard
  const aspect = canvasAspectFor(nominal)
  const quad = useMemo(() => (fp ? quadForFootprint(fp, aspect, nominal) : guessQuad(nominal, aspect)), [fp, aspect, nominal])
  const rect = useMemo(() => localToRect(layout, quad), [layout, quad])
  const ring = useMemo(() => createSaltRing(hashString(creature.id) % 997), [creature.id])
  const fx = useMemo(() => ({ salt: createFxProxy(), dissolve: createFxProxy(), ecto: createFxProxy(), post: createPostProxy() }), [])
  const latest = useRef({ layout, quad, mode, reduced, onHandover })
  latest.current = { layout, quad, mode, reduced, onHandover }
  const ringHidden = useRef(false)
  const live3d = useRef(false)
  const handed = useRef(false)
  const revealed = useRef(false)

  const drawRing = useCallback(() => {
    const c = ringCanvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || ringHidden.current) return
    const { layout: l, mode: m, reduced: calm } = latest.current
    const p = currentPalette()
    ctx.setTransform(c.width / l.viewport.width, 0, 0, c.height / l.viewport.height, 0, 0)
    ring.draw(ctx, { progress: fx.salt.progress, time: performance.now() / 1000, calm, colors: { salt: p.bone, seal: m === 'banish' ? p.blood : p.violet } })
  }, [ring, fx])

  // size the ring canvas and project its grains whenever the camera changes (mount, resize, rotate)
  useLayoutEffect(() => {
    const c = ringCanvas.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    c.width = Math.max(1, Math.round(layout.viewport.width * dpr))
    c.height = Math.max(1, Math.round(layout.viewport.height * dpr))
    ring.setLayout(layout)
    drawRing()
  }, [layout, ring, drawRing])

  const finish = useCallback(() => {
    if (finished.current) return
    finished.current = true
    onDone()
  }, [onDone])
  const skip = useCallback(() => {
    tl.current?.progress(1, true) // jump to the end without firing the mid-ritual sounds
    finish()
  }, [finish])

  useEffect(() => {
    skipRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        skip()
      } else if (e.key === 'Tab') {
        e.preventDefault() // the only control is Skip: keep focus on it
        skipRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [skip])

  // Where the living creature really stands inside its canvas: measured once, then the canvas is resized so the creature
  // fits the nominal box and stands on the ring centre. The creature stays invisible until that settles (a few frames).
  useEffect(() => {
    if (!product || fp) return
    let raf = 0
    const t0 = performance.now()
    const step = () => {
      const canvas = subject.current?.querySelector('canvas')
      // a fresh canvas is 300x150; the thumb hub resizes it right before its first draw, so any other size means it has drawn
      if (canvas instanceof HTMLCanvasElement && (canvas.width !== 300 || canvas.height !== 150)) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          try {
            const b = alphaBounds(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
            if (b) return void setFp(b)
          } catch {
            return void setFp(FULL_FOOTPRINT) // tainted or unreadable canvas: trust the nominal box
          }
        }
      } else if (!webgl || (!canvas && performance.now() - t0 > 1200)) {
        return void setFp(FULL_FOOTPRINT) // plain <img> creature
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [product, fp, webgl])

  // The creature wakes startled: fade in, a poke, a recoil. Inserted into the ONE timeline at its current time.
  useEffect(() => {
    const t = tl.current
    if (!fp || revealed.current || !t) return
    let raf = 0
    let frames = 0
    const reveal = () => {
      const el = subject.current
      if (!el || revealed.current) return
      revealed.current = true
      mark('creature-revealed')
      const calm = latest.current.reduced
      if (finished.current || t.progress() >= 1 || handed.current) return void gsap.set(el, { opacity: handed.current ? 0 : 1 })
      t.add(gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: calm ? 0.2 : 0.14, ease: 'power2.out' }), t.time())
      if (!calm) {
        setPoke((n) => n + 1)
        t.add(gsap.fromTo(el, { scaleY: 0.92 }, { scaleY: 1, duration: 0.42, ease: 'back.out(2.2)', transformOrigin: '50% 100%' }), t.time())
      }
    }
    // the canvas is resized to its measured box: give the creature thumb a few frames to redraw before it shows
    const wait = () => {
      if (++frames >= 5) reveal()
      else raf = requestAnimationFrame(wait)
    }
    raf = requestAnimationFrame(wait)
    return () => cancelAnimationFrame(raf)
  }, [fp])

  // THE timeline. Built in a layout effect so the sound and the first tick land on the press, never behind a chunk or a compile.
  useLayoutEffect(() => {
    const calm = latest.current.reduced
    const el = stage.el
    el.dataset.live = '1'
    el.style.transform = '' // un-park (the stage may already be compiled and waiting off-screen)
    mark('press')
    play('saltSizzle', { intensity: 0.8 })

    const t = createExorcismSequence(
      { salt: fx.salt, dissolve: fx.dissolve, ecto: fx.ecto, post: fx.post },
      { calm, pour: calm ? 1.4 : POUR_S, plea: calm ? 0.9 : PLEA_HOLD_S },
    )
    tl.current = t
    const at = (label: string) => t.labels[label] ?? 0
    const words = root.current?.querySelectorAll('[data-word]') ?? []
    const body = subject.current
    const fadeTargets = [el, root.current, skipWrap.current].filter((e): e is HTMLDivElement => e !== null)

    // press feedback: the page goes to void, the salt starts to pour (same instant)
    t.fromTo(el, { opacity: 0 }, { opacity: 1, duration: calm ? 0.1 : 0.16, ease: 'power2.out' }, 0)
    let first = true
    t.eventCallback('onUpdate', () => {
      if (first) {
        first = false
        mark('first-motion')
      }
      drawRing()
    })

    // the plea starts while the salt is still being poured, so it can be read before the seal
    const pleaAt = calm ? 0.25 : Math.max(0.5, at('plea') - 1)
    t.call(() => setPhase(1), [], pleaAt)
    if (slip.current) {
      if (calm) t.set(slip.current, { opacity: 1 }, pleaAt)
      else t.fromTo(slip.current, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.25, ease: 'expo.out' }, pleaAt)
    }
    if (!calm) {
      t.fromTo(words, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3, stagger: Math.min(0.07, 0.9 / Math.max(1, words.length)), ease: 'expo.out' }, pleaAt)
      if (body) {
        const shakeAt = Math.max(0.6, at('seal') - 0.8)
        t.to(body, { keyframes: { x: [0, -9, 8, -7, 6, -4, 2, 0], scaleY: [1, 0.95, 1.03, 0.96, 1] }, duration: 0.8, ease: 'none', transformOrigin: '50% 100%' }, shakeAt)
        t.call(() => setPoke((n) => n + 1), [], shakeAt)
      }
    }

    // the seal flares (3D: bloom + glitch, 2D: the ring ignites); the creature canvas becomes the dissolve plane, same pixels
    t.call(() => play('possessionGlitch', { intensity: 0.6 }), [], at('seal'))
    const canvasEl = () => subject.current?.querySelector('canvas')
    const handoff = () => {
      const c = canvasEl()
      return live3d.current && c instanceof HTMLCanvasElement && stage.handoff(c, latest.current.quad)
    }
    t.call(
      () => {
        if (handoff()) handed.current = true
      },
      [],
      Math.max(0, at('seal') - 0.06),
    )
    t.call(
      () => {
        if (handed.current) handoff() // freshest pixels
      },
      [],
      at('seal') + 0.08,
    )
    t.call(
      () => {
        if (handed.current && subject.current) {
          subject.current.style.opacity = '0'
          mark('handoff')
        }
      },
      [],
      at('seal') + 0.14,
    )

    t.call(
      () => {
        setPhase(2)
        play('dissolve', { intensity: calm ? 0.6 : 0.9 })
      },
      [],
      at('vaporise'),
    )
    // 2D burn (the path when 3D never joined): bottom first behind a CSS mask edge, or a plain fade when calm
    if (body) {
      const burn = { p: 0 }
      t.to(
        burn,
        {
          p: 1,
          duration: calm ? 0.6 : 1.4,
          ease: 'none',
          onUpdate: () => {
            if (handed.current) return
            if (calm) body.style.opacity = String(1 - burn.p)
            else {
              const e = burnAt(burn.p) * 108 - 4
              body.style.setProperty('mask-image', `linear-gradient(to top, transparent ${e - 4}%, black ${e + 4}%)`)
            }
          },
        },
        at('vaporise'),
      )
    }

    // the 3D stage joins whenever it has drawn real frames; the one timeline carries on at its own value
    let offCompiled: () => void = () => undefined
    let offFrames: () => void = () => undefined
    if (!calm) {
      const join = () => {
        const h = stage.handles
        if (!h) return
        fx.salt.attach(h.salt)
        fx.dissolve.attach(h.dissolve)
        fx.ecto.attach(h.ecto)
        fx.post.attach(h.post)
        offFrames = stage.whenFrames(2, () => {
          live3d.current = true
          wrap.current?.setAttribute('data-rite-stage', '3d')
          mark('stage-live')
          const c = ringCanvas.current
          if (c && !finished.current && t.progress() < 1) t.add(gsap.to(c, { opacity: 0, duration: 0.22, ease: 'power1.out', onComplete: () => void (ringHidden.current = true) }), t.time())
        })
      }
      offCompiled = stage.whenCompiled(join)
    }

    // the handover: the scene holds its breath while the page behind the veil changes, then the final fade reveals it
    const handoverAt = Math.max(at('vaporise') + (calm ? 0.65 : 0.2), at('gone') - 0.7)
    t.call(
      () => {
        t.pause()
        mark('handover')
        latest.current.onHandover()
        void settle().then(() => {
          if (tl.current === t && !finished.current) t.play()
        })
      },
      [],
      handoverAt,
    )

    // a stage that is not compiled by now would freeze the ritual when it finally compiles: the 2D layer carries this one
    t.call(() => stage.abandon(), [], JOIN_DEADLINE_S)

    // the only fade: the whole ritual (and its Skip button) lifts away at the very end
    t.to(fadeTargets, { opacity: 0, duration: 0.3, ease: 'power3.in' }, Math.max(0, at('gone') - 0.3))
    t.eventCallback('onComplete', finish)
    wrap.current?.setAttribute('data-rite-length', t.duration().toFixed(2))
    t.play(0)
    return () => {
      offCompiled()
      offFrames()
      t.kill()
      tl.current = null
    }
    // the timeline is built once per rite; everything it needs that can change (layout, quad, mode) is read from `latest`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const words = plea.split(/\s+/)
  const live =
    phase === 0
      ? 'Salt circle closing.'
      : phase === 1
        ? `${creature.name} ${mode === 'sleep' ? 'murmurs' : 'pleads'}: ${plea}`
        : mode === 'sleep'
          ? `${creature.name} is drifting off.`
          : `${creature.name} is dissolving.`

  return createPortal(
    // The dialog itself never fades (Skip stays visible and the page behind never shows through, the stage container is the
    // void veil underneath); `root` holds the 2D layers and lifts away at the end with the veil.
    <div
      ref={wrap}
      role="dialog"
      aria-modal="true"
      aria-label={`Exorcism of ${creature.name}`}
      className="fixed inset-0 z-(--z-cinematic)"
      data-exorcism-rite={creature.id}
      data-rite-stage="2d"
    >
      <div ref={root} className="absolute inset-0 overflow-hidden">
        <canvas ref={ringCanvas} aria-hidden className="absolute inset-0 size-full" />

        {product && (
          // the living creature, pinned to the rectangle the 3D billboard projects to (layout.rect semantics: same camera)
          <div className="pointer-events-none absolute" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
            <div ref={subject} className="size-full" style={{ opacity: 0 }}>
              <CreatureThumb creature={creature} product={product} gaze={false} pokeKey={poke} fps={30} />
            </div>
          </div>
        )}

        {/* The plea slip: laid out in full (so the box never grows and the quote marks stay glued to the first and last
            word) but it appears only when the plea starts; the words are then revealed one by one. */}
        <figure
          ref={slip}
          data-plea-slip={phase === 0 ? 'hidden' : 'shown'}
          style={{ opacity: 0 }}
          className="absolute inset-x-4 bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+4.5rem)] mx-auto flex max-w-[44ch] flex-col items-center gap-2 text-center md:inset-x-52 md:bottom-[4dvh]"
        >
          <figcaption className="font-mono text-label uppercase tracking-label text-ash">
            {creature.name} {mode === 'sleep' ? 'murmurs' : 'pleads'}
          </figcaption>
          <blockquote lang={lang} className="paper -rotate-1 rounded-stamp border-2 border-ink px-4 py-3 text-lead font-medium text-void shadow-hard">
            {words.map((w, i) => (
              <span key={i}>
                <span data-word className={cn('inline-block', !reduced && 'opacity-0')}>
                  {i === 0 && <span aria-hidden>“</span>}
                  {w}
                  {i === words.length - 1 && <span aria-hidden>”</span>}
                </span>
                {i < words.length - 1 ? ' ' : ''}
              </span>
            ))}
          </blockquote>
        </figure>

        <p className="sr-only" aria-live="polite">
          {live}
        </p>
      </div>

      <div ref={skipWrap} className="fixed right-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] md:right-10">
        <StickerButton ref={skipRef} variant="secondary" onClick={skip} sound={false}>
          Skip the ritual
        </StickerButton>
      </div>
    </div>,
    document.body,
  )
}
