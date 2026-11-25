/**
 * The Exorcism Ritual overlay (F43). The FX kit stages it (docs/_handoff/FX.md): a `LabStage` with the hand-poured
 * `SaltCircle` on the lab floor, the creature's real cutout as a `CutoutDissolve` plane and an `EctoParticles` burst,
 * all driven by `createExorcismSequence` (salt, plea, seal, vaporise, gone). During the plea the LIVING creature
 * (`CreatureThumb`, projected exactly over the 3D cutout plane) shakes and says its own `exorcismPlea` as a caption;
 * at the seal flare (PostFX glitch) it hands over to the 3D cutout, which burns away into ectoplasm.
 * Portal at --z-cinematic, never traps: "Skip the ritual" lives in a layer that never fades, is focused from mount
 * and Escape skips from mount. The dialog is opaque void from the first paint (the salt ring and the living
 * creature are drawn in 2D while the 3D stage compiles); the plea slip fades in with its first word; only the
 * closing fade at the very end reveals the page.
 * Nominal length is about 5.4 s on the 3D path (plea hold 1.1 s) plus at most STAGE_WAIT_S of lead-in: under 6 s.
 * Reduced motion: the sequence runs calm (about 3.4 s); the effects switch to fades by themselves; no shake.
 * No WebGL: the 2D creature burns away with a CSS mask over a static ring (same timeline, same captions).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, SRGBColorSpace, Texture, Vector3 } from 'three'
import type { Creature, Product } from '@shared/schemas'
import { hashString } from '@shared/personalities'
import { useSfx } from '@/engine/audio'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { CutoutDissolve, EctoParticles, FX_COLORS, LabStage, SaltCircle, type EctoHandle, type FxHandle, type PostFXHandle } from '@/components/fx3d'
import { createExorcismSequence } from '@/components/fx3d/sequences'
import { StickerButton } from '@/components/ui/StickerButton'
import { loadImage, useImageUrl } from '@/services/images'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { burnAt } from './dissolve'
import { pleaFor, type ExorciseMode } from './exorciseSession'

export interface ExorcismRiteProps {
  creature: Creature
  product: Product | null
  mode: ExorciseMode
  onDone: () => void
}

type V3 = [number, number, number]
interface RiteCamera {
  position: V3
  target: V3
  fov: number
}

/** Seconds before the ritual starts anyway if the 3D stage has not drawn its first frame (slow GPU, lost context). */
const STAGE_WAIT_S = 0.6
/** Seconds the plea is held between pouring the salt and the seal (the FX default is 1.6). */
const PLEA_HOLD_S = 1.1
/** CreatureThumb frames the cutout with 0.05 creature heights of padding on each side. */
const THUMB_PAD = 1.1
const SALT_R = 1.05

/** World layout of the ritual: plane size from the cutout aspect, camera far enough back to fit the circle. */
function layout(product: Product | null, aspect: number) {
  const ratio = product ? product.cutoutSize.h / Math.max(1, product.cutoutSize.w) : 1
  const height = Math.min(1.3, 0.95 * ratio)
  const width = height / ratio
  const cy = height / 2 + 0.03
  const fov = aspect < 1 ? 46 : 34
  const halfTan = Math.tan(((fov / 2) * Math.PI) / 180)
  // the salt circle (diameter 2 * SALT_R) plus a margin must fit horizontally
  // (portrait screens get a thinner margin so the creature is not tiny)
  const z = Math.min(9, Math.max(3.1, (SALT_R + (aspect < 1 ? 0.14 : 0.3)) / (halfTan * Math.max(0.3, aspect))))
  // aim a little lower than the creature so the scene sits high in the frame and the plea slip has the floor below
  const camera: RiteCamera = { position: [0, cy + 0.45, z] as V3, target: [0, cy - (aspect < 1 ? 0.62 : 0.5), 0] as V3, fov }
  return { width, height, cy, camera }
}

/**
 * Projects the cutout plane to screen space every frame and pins the DOM creature onto it. It projects with its own probe
 * camera built from the same position, target and fov the stage uses, so the pin never depends on the stage camera's
 * matrices being up to date inside a useFrame callback (they lag by a frame and are identity on the first one).
 */
function PinToPlane({ el, width, height, cy, cam, onFirstFrame }: { el: RefObject<HTMLDivElement | null>; width: number; height: number; cy: number; cam: RiteCamera; onFirstFrame: () => void }) {
  const size = useThree((s) => s.size)
  const v = useRef(new Vector3())
  const first = useRef(true)
  const probe = useMemo(() => {
    const c = new PerspectiveCamera(cam.fov, 1, 0.1, 90)
    c.position.fromArray(cam.position)
    c.lookAt(cam.target[0], cam.target[1], cam.target[2])
    return c
  }, [cam])
  useFrame(() => {
    const node = el.current
    if (node && size.width > 0 && size.height > 0) {
      probe.aspect = size.width / size.height
      probe.updateProjectionMatrix()
      probe.updateMatrixWorld(true)
      const p = v.current
      p.set(-width / 2, cy + height / 2, 0).project(probe)
      const x0 = ((p.x + 1) / 2) * size.width
      const y0 = ((1 - p.y) / 2) * size.height
      p.set(width / 2, cy - height / 2, 0).project(probe)
      const x1 = ((p.x + 1) / 2) * size.width
      const y1 = ((1 - p.y) / 2) * size.height
      const w = (x1 - x0) * THUMB_PAD
      const h = (y1 - y0) * THUMB_PAD
      node.style.left = `${(x0 + x1) / 2 - w / 2}px`
      node.style.top = `${(y0 + y1) / 2 - h / 2}px`
      node.style.width = `${w}px`
      node.style.height = `${h}px`
    }
    if (first.current) {
      first.current = false
      onFirstFrame()
    }
  })
  return null
}
/** The creature's own cutout as an sRGB texture for CutoutDissolve (null until decoded or when it fails). */
function useCutoutTexture(product: Product | null) {
  const [state, setState] = useState<{ tex: Texture | null; done: boolean }>({ tex: null, done: !product })
  useEffect(() => {
    if (!product) return
    let live = true
    let tex: Texture | null = null
    loadImage(product.cutout)
      .then((img) => {
        if (!live) return
        tex = new Texture(img)
        tex.colorSpace = SRGBColorSpace
        tex.needsUpdate = true
        setState({ tex, done: true })
      })
      .catch(() => live && setState({ tex: null, done: true }))
    return () => {
      live = false
      tex?.dispose()
    }
  }, [product])
  return state
}

export function ExorcismRite({ creature, product, mode, onDone }: ExorcismRiteProps) {
  const reduced = useReducedMotion()
  const play = useSfx()
  const plea = pleaFor(creature, mode)
  const lang = creature.voiceConfig.language === 'hi' ? 'hi' : undefined
  const [webgl] = useState(() => hasWebGL())
  const [geo] = useState(() => layout(product, window.innerWidth / Math.max(1, window.innerHeight)))
  const cutout = useCutoutTexture(webgl ? product : null)
  const cutoutSrc = useImageUrl(product?.cutout)
  const [framed, setFramed] = useState(false)
  const [waited, setWaited] = useState(false)
  const [phase, setPhase] = useState<0 | 1 | 2>(0)
  const [handedOver, setHandedOver] = useState(false)
  const [poke, setPoke] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const skipWrap = useRef<HTMLDivElement>(null)
  const pin = useRef<HTMLDivElement>(null)
  const subject = useRef<HTMLDivElement>(null)
  const skipRef = useRef<HTMLButtonElement>(null)
  const salt = useRef<FxHandle>(null)
  const dissolve = useRef<FxHandle>(null)
  const ecto = useRef<EctoHandle>(null)
  const post = useRef<PostFXHandle>(null)
  const tl = useRef<ReturnType<typeof createExorcismSequence> | null>(null)
  const finished = useRef(false)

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

  // Mount the effects first (shader compile is one hitch), then run; never wait on a stalled GPU.
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), STAGE_WAIT_S * 1000)
    return () => clearTimeout(t)
  }, [])
  const stage3d = webgl && cutout.done && framed
  const ready = !webgl || stage3d || waited

  const onFirstFrame = useCallback(() => setFramed(true), [])

  // Which stage runs is decided once, when the ritual starts, so the DOM subject never swaps mid-timeline.
  const [run, setRun] = useState<{ three: boolean } | null>(null)
  useEffect(() => {
    if (ready && !run) setRun({ three: stage3d && cutout.tex !== null })
  }, [ready, run, stage3d, cutout.tex])
  const three = run ? run.three : false

  useEffect(() => {
    if (!run || tl.current) return
    const has3d = run.three && dissolve.current !== null
    const t = createExorcismSequence(
      { salt: run.three ? salt.current : null, dissolve: has3d ? dissolve.current : null, ecto: run.three ? ecto.current : null, post: run.three ? post.current : null },
      { calm: reduced, plea: reduced ? 0.9 : PLEA_HOLD_S },
    )
    tl.current = t
    const at = (label: string) => t.labels[label] ?? 0
    const words = root.current?.querySelectorAll('[data-word]') ?? []
    const body = subject.current

    t.call(() => play('saltSizzle', { intensity: 0.8 }), [], 0)
    // the plea starts while the salt is still being poured, so it can be read before the seal
    const pleaAt = reduced ? 0.25 : Math.max(0.5, at('plea') - 1)
    t.call(() => setPhase(1), [], pleaAt)
    if (!reduced) t.fromTo(words, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3, stagger: Math.min(0.12, 1.6 / Math.max(1, words.length)), ease: 'expo.out' }, pleaAt)
    if (body && !reduced) {
      t.to(body, { keyframes: { x: [0, -9, 8, -7, 6, -4, 2, 0], scaleY: [1, 0.95, 1.03, 0.96, 1] }, duration: 0.8, ease: 'none', transformOrigin: '50% 100%' }, at('plea') + 0.4)
      t.call(() => setPoke((n) => n + 1), [], at('plea') + 0.4)
    }
    t.call(() => play('possessionGlitch', { intensity: 0.6 }), [], at('seal'))
    t.call(
      () => {
        setPhase(2)
        play('dissolve', { intensity: reduced ? 0.6 : 0.9 })
      },
      [],
      at('vaporise'),
    )
    if (has3d && body) {
      // hand the living creature over to its 3D cutout under the seal flare (the glitch covers the swap)
      t.call(() => setHandedOver(true), [], at('seal') + 0.12)
      t.to(body, { opacity: 0, duration: 0.14, ease: 'none' }, at('seal') + 0.12)
    } else if (body) {
      // no 3D cutout: the 2D creature burns away bottom-first
      const state = { p: 0 }
      const el = body
      t.to(
        state,
        {
          p: 1,
          duration: reduced ? 0.6 : 1.4,
          ease: 'none',
          onUpdate: () => {
            if (reduced) el.style.opacity = String(1 - state.p)
            else {
              const e = burnAt(state.p) * 108 - 4
              el.style.setProperty('mask-image', `linear-gradient(to top, transparent ${e - 4}%, black ${e + 4}%)`)
            }
          },
        },
        at('vaporise'),
      )
    }
    // the only fade: the whole ritual (and its Skip button) lifts away at the very end
    const fadeTargets = [root.current, skipWrap.current].filter((e): e is HTMLDivElement => e !== null)
    t.to(fadeTargets, { opacity: 0, duration: 0.3, ease: 'power3.in' }, Math.max(0, at('gone') - 0.3))
    t.eventCallback('onComplete', finish)
    wrap.current?.setAttribute('data-rite-length', t.duration().toFixed(2))
    t.play(0)
  }, [run, reduced, play, finish])

  useEffect(() => () => void tl.current?.kill(), [])

  const words = plea.split(/\s+/)
  const live =
    phase === 0
      ? 'Salt circle closing.'
      : phase === 1
        ? `${creature.name} ${mode === 'sleep' ? 'murmurs' : 'pleads'}: ${plea}`
        : mode === 'sleep'
          ? `${creature.name} is drifting off.`
          : `${creature.name} is dissolving.`
  const seal = mode === 'banish' ? 'var(--color-blood)' : 'var(--color-violet)'
  const ratio = product ? product.cutoutSize.w / Math.max(1, product.cutoutSize.h) : 1

  return createPortal(
    // The dialog itself never fades (Skip stays visible and the page behind never shows through); `root` is the
    // opaque void stage and is the only layer that lifts away at the end.
    <div
      ref={wrap}
      role="dialog"
      aria-modal="true"
      aria-label={`Exorcism of ${creature.name}`}
      className="fixed inset-0 z-(--z-cinematic)"
      data-exorcism-rite={creature.id}
      data-rite-stage={three ? '3d' : '2d'}
    >
      <div ref={root} className="absolute inset-0 overflow-hidden bg-void">
        {webgl && (
          <div className="absolute inset-0" aria-hidden>
            <LabStage camera={geo.camera} parallax={0} atmosphere={false} postfxRef={post} postfx={{ bloom: 0.9 }} fallback={<span />}>
              <SaltCircle ref={salt} radius={SALT_R} position={[0, 0.012, 0]} sealColor={mode === 'banish' ? FX_COLORS.blood : FX_COLORS.violet} progress={0} seed={hashString(creature.id) % 97} />
              {cutout.tex && (
                <group visible={handedOver}>
                  <CutoutDissolve ref={dissolve} map={cutout.tex} width={geo.width} height={geo.height} position={[0, geo.cy, 0]} progress={0} seed={hashString(creature.id) % 89} />
                </group>
              )}
              <EctoParticles ref={ecto} mode="burst" attractor={[0, geo.cy, 0]} area={[geo.width * 1.4, geo.height, geo.width * 1.4]} count={640} size={0.04} progress={0} seed={hashString(creature.id) % 83} />
              <PinToPlane el={pin} width={geo.width} height={geo.height} cy={geo.cy} cam={geo.camera} onFirstFrame={onFirstFrame} />
            </LabStage>
          </div>
        )}

        {three ? (
          // pinned to the projected cutout plane by PinToPlane (left/top/width/height written per frame)
          <div ref={pin} className="pointer-events-none absolute">
            {product && (
              <div ref={subject} className="size-full">
                <CreatureThumb creature={creature} product={product} gaze={false} pokeKey={poke} fps={30} />
              </div>
            )}
          </div>
        ) : (
          // The 2D salt ring is on screen from the first paint (while the 3D stage compiles) and stays for the 2D fallback.
          <div className="absolute inset-x-0 top-[8dvh] grid place-items-center" aria-hidden>
            <div className="relative grid aspect-square w-[min(78vw,52dvh)] place-items-center">
              <svg viewBox="0 0 200 200" className="absolute inset-0 size-full">
                <circle cx="100" cy="100" r="94" fill="none" stroke={seal} strokeOpacity="0.2" strokeWidth="8" />
                <circle cx="100" cy="100" r="88" fill="none" stroke="var(--color-bone)" strokeOpacity="0.6" strokeWidth="3" strokeDasharray="0.8 3.2" strokeLinecap="round" />
              </svg>
              {/* until the ritual starts the creature's own cutout stands in the ring (the 3D stage may still be compiling) */}
              {!run && cutoutSrc && <img src={cutoutSrc} alt="" draggable={false} className="relative h-[58%] object-contain" style={{ aspectRatio: `${ratio}` }} />}
              {run && product && (
                <div ref={subject} className="relative h-[58%]" style={{ aspectRatio: `${ratio}` }}>
                  <CreatureThumb creature={creature} product={product} gaze={false} pokeKey={poke} fps={30} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* The plea slip: laid out in full (so the box never grows and the quote marks stay glued to the first and
            last word) but it fades in only when the plea starts; the words are then revealed one by one. */}
        <figure
          data-plea-slip={phase === 0 ? 'hidden' : 'shown'}
          className={cn(
            'absolute inset-x-4 bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+4.5rem)] mx-auto flex max-w-[44ch] flex-col items-center gap-2 text-center transition-opacity duration-300 md:inset-x-52 md:bottom-[4dvh]',
            // the slip appears with its first word, never as an empty paper box
            phase === 0 && 'opacity-0',
          )}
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
