/**
 * CreatureStage — the living creature in React Three Fiber. CLAUDE.md §3.2, docs/06 §5.
 * Pointer / touch gaze tracking, poke on click / tap / Enter / Space, speech-driven lip-sync, sleep ↔ awake,
 * Midnight look, reduced motion, pauses when offscreen or the tab is hidden, DPR capped.
 * Without WebGL it falls back to the static cutout (the Demo Crypt must work everywhere — CLAUDE.md §13.3).
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import * as THREE from 'three'
import clsx from 'clsx'
import type { Creature, Emotion, Product } from '@shared/schemas'
import type { SpeechHandle } from '@/engine/contracts'
import { CreatureView } from '@/engine/creature/CreatureView'
import { frameCamera } from '@/engine/creature/framing'
import { createAnimator, type RigPose, type SpeechInput } from '@/engine/rig/animator'
import { clampDisk } from '@/engine/rig/math'
import { motionFor } from '@/engine/rig/motion'
import { useImageUrl } from '@/services/images'
import { useMidnight, useReducedMotion } from '@/state/session'
import { hasWebGL, useCreatureImage } from './useCreatureImage'

export interface CreatureStageProps {
  creature: Creature
  product: Product
  /** a playing (or about to play) utterance — the mouth follows SpeechHandle.sample() */
  speech?: SpeechHandle | null
  emotion?: Emotion
  /** pokeable + keyboard focusable (default true) */
  interactive?: boolean
  sleeping?: boolean
  onPoke?: () => void
  /** change this number to poke programmatically (a "Poke" button, a reel cue) */
  pokeKey?: number
  className?: string
  quality?: 'high' | 'low'
  /** framing tweaks: align 0 bottom … 0.5 centre, zoom > 1 crops in */
  framing?: { align?: number; zoom?: number; padding?: number }
  /** called every frame with the current pose (keep it cheap — use a ref, not setState) */
  onPose?: (pose: RigPose) => void
  /** the underlying view once created (advanced: face anchor editing, overlays) */
  onReady?: (view: CreatureView) => void
}

/** static fallback (no WebGL / image error): the cutout gently breathes */
const BREATHE_CSS = '@keyframes creature-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.015,1.025)}}'

export function CreatureStage(props: CreatureStageProps) {
  const { creature, product, interactive = true, className, quality = 'high' } = props
  const wrapRef = useRef<HTMLDivElement>(null)
  const img = useCreatureImage(product.cutout)
  const fallbackUrl = useImageUrl(product.cutout)
  const reduced = useReducedMotion()
  const midnight = useMidnight()
  const visible = useStageVisible(wrapRef)
  const [webgl] = useState(() => hasWebGL())
  const pokes = useRef(0)
  const onPokeRef = useRef(props.onPoke)
  onPokeRef.current = props.onPoke

  const poke = useCallback(() => {
    pokes.current += 1
    onPokeRef.current?.()
  }, [])

  useEffect(() => {
    if (props.pokeKey) poke()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.pokeKey])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      poke()
    }
  }

  const label = interactive ? `Poke ${creature.name}` : `${creature.name}, a possessed ${product.name}`
  const live = webgl && img.status === 'ready'

  return (
    <div
      ref={wrapRef}
      className={clsx('relative isolate select-none outline-none focus-visible:ring-2 focus-visible:ring-ecto/70 rounded-card', className)}
      role={interactive ? 'button' : 'img'}
      tabIndex={interactive ? 0 : undefined}
      aria-label={label}
      onKeyDown={interactive ? onKeyDown : undefined}
      data-creature-stage={creature.id}
    >
      {live ? (
        <Canvas
          className="absolute! inset-0"
          frameloop={visible ? 'always' : 'never'}
          dpr={quality === 'high' ? [1, 2] : [1, 1.25]}
          flat
          gl={{ alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' }}
          camera={{ fov: 28, position: [0, 0.5, 4], near: 0.05, far: 100 }}
          aria-hidden
        >
          <CreatureScene
            {...props}
            image={img.image}
            reduced={reduced}
            midnight={midnight}
            pokes={pokes}
            onHit={interactive ? poke : undefined}
            quality={quality}
          />
        </Canvas>
      ) : fallbackUrl && img.status !== 'loading' ? (
        <>
          <style>{BREATHE_CSS}</style>
          <img
            src={fallbackUrl}
            alt=""
            draggable={false}
            className={clsx('absolute inset-0 m-auto h-[88%] w-[88%] object-contain', !reduced && 'motion-safe:animate-[creature-breathe_3.6s_ease-in-out_infinite]')}
            style={{ transformOrigin: '50% 100%' }}
          />
        </>
      ) : null}
    </div>
  )
}

interface SceneProps extends CreatureStageProps {
  image: HTMLImageElement
  reduced: boolean
  midnight: boolean
  pokes: React.RefObject<number>
  onHit?: () => void
}

const tmpV = new THREE.Vector3()

function CreatureScene(p: SceneProps) {
  const { creature, product, image, quality = 'high' } = p
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  const gl = useThree((s) => s.gl)

  const view = useMemo(
    () => {
      const v = new CreatureView({ image, faceAnchor: product.faceAnchor, appearance: creature.appearance, quality })
      v.visible = false // shown once its shaders are compiled (below); three never draws or compiles a hidden object
      return v
    },
    // the view is rebuilt only when the pixels or quality change; anchor/appearance update in place below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [image, quality],
  )
  useEffect(() => () => view.dispose(), [view])

  const anchorKey = JSON.stringify(product.faceAnchor)
  useEffect(() => {
    view.setFaceAnchor(product.faceAnchor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, anchorKey])
  const appearanceKey = JSON.stringify(creature.appearance)
  useEffect(() => {
    view.setAppearance(creature.appearance)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, appearanceKey])

  const animator = useMemo(
    () =>
      createAnimator({
        seed: creature.id,
        motion: motionFor(creature.personalityCardId, creature.sliders),
        eyeStyle: creature.appearance.eyeStyle,
        mouthStyle: creature.appearance.mouthStyle,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [creature.id],
  )
  const motionKey = `${creature.personalityCardId}|${JSON.stringify(creature.sliders)}|${creature.appearance.eyeStyle}|${creature.appearance.mouthStyle}`
  useEffect(() => {
    animator.setMotion(motionFor(creature.personalityCardId, creature.sliders))
    animator.setStyles(creature.appearance.eyeStyle, creature.appearance.mouthStyle)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animator, motionKey])

  // Compile the creature's shaders before it shows: with KHR_parallel_shader_compile the GPU process compiles while the
  // page stays responsive, instead of the first frame blocking the main thread for the whole compile. Without the
  // extension it resolves at once and the first frame compiles as before. onReady fires once the creature can draw.
  const scene = useThree((s) => s.scene)
  const [shown, setShown] = useState<CreatureView | null>(null)
  useEffect(() => {
    let live = true
    const show = () => {
      if (!live) return
      view.visible = true
      setShown(view)
    }
    try {
      gl.compileAsync(view, camera, scene).then(show, show)
    } catch {
      show()
    }
    // a compile that never reports back (lost context) must not hide the creature for good: draw it, compiling as before
    const late = window.setTimeout(show, 4000)
    return () => {
      live = false
      window.clearTimeout(late)
    }
  }, [gl, view, camera, scene])

  const readyRef = useRef(p.onReady)
  readyRef.current = p.onReady
  useEffect(() => {
    if (shown === view) readyRef.current?.(view)
  }, [shown, view])

  // framing
  const fr = p.framing
  useEffect(() => {
    frameCamera(camera, view.frameBox(0.03), size.width / Math.max(1, size.height), { align: fr?.align ?? 0.4, zoom: fr?.zoom, padding: fr?.padding })
    // appearanceKey: a crown or horns toggled live change the frame box, so re-frame when the look changes
  }, [camera, view, size.width, size.height, fr?.align, fr?.zoom, fr?.padding, appearanceKey])

  // pointer / touch anywhere on the page → gaze
  const pointer = useRef<{ x: number; y: number; t: number } | null>(null)
  useEffect(() => {
    const on = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY, t: performance.now() }
    }
    const off = () => {
      pointer.current = null
    }
    window.addEventListener('pointermove', on, { passive: true })
    window.addEventListener('pointerdown', on, { passive: true })
    document.documentElement.addEventListener('pointerleave', off)
    return () => {
      window.removeEventListener('pointermove', on)
      window.removeEventListener('pointerdown', on)
      document.documentElement.removeEventListener('pointerleave', off)
    }
  }, [])

  const t0 = useRef(performance.now())
  const speechStart = useRef<number | null>(null)
  const live = useRef(p)
  live.current = p

  useFrame(() => {
    const q = live.current
    const now = performance.now()
    let look: { x: number; y: number } | null = null
    const ptr = pointer.current
    if (ptr && now - ptr.t < 6000) {
      const rect = gl.domElement.getBoundingClientRect()
      view.faceCenter(tmpV)
      view.localToWorld(tmpV)
      tmpV.project(camera)
      const fx = rect.left + (tmpV.x * 0.5 + 0.5) * rect.width
      const fy = rect.top + (-tmpV.y * 0.5 + 0.5) * rect.height
      const R = Math.max(220, Math.max(rect.width, rect.height) * 0.55)
      const dx = (ptr.x - fx) / R
      const dy = (ptr.y - fy) / R
      // soft saturation: near the face the eyes track precisely, far away they settle at the rim
      const l = Math.hypot(dx, dy)
      const k = l > 0 ? Math.tanh(l) / l : 0
      look = clampDisk(dx * k, dy * k, 1)
    }
    let speech: SpeechInput | null = null
    const h = q.speech
    if (h && h.playing) {
      // VoiceHandle (src/engine/voice) exposes the audio clock itself → exact sync; plain handles: observed start
      const own = (h as { elapsedMs?: unknown }).elapsedMs
      if (speechStart.current === null) speechStart.current = now
      const el = typeof own === 'function' ? (own as () => number).call(h) : now - speechStart.current
      if (el >= 0) speech = { elapsedMs: el, sample: h.sample(el), timeline: h.timeline }
    } else speechStart.current = null
    const n = q.pokes.current ?? 0
    q.pokes.current = 0
    const pose = animator.update(now - t0.current, {
      pointer: look,
      emotion: q.emotion,
      poke: n > 0 ? Math.min(1.5, 0.8 + 0.2 * n) : undefined,
      awake: !q.sleeping,
      cursed: q.midnight || q.creature.cursedVariant,
      speech,
      reducedMotion: q.reduced,
    })
    view.setPose(pose)
    q.onPose?.(pose)
  })

  const onPointerDown = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      const hit = live.current.onHit
      if (!hit) return
      if (e.object.name === 'creature-shadow') return
      if (e.object.name === 'creature-body' && e.uv && !view.opaqueAtUv(e.uv.x, e.uv.y)) return
      e.stopPropagation()
      hit()
    },
    [view],
  )

  return <primitive object={view} onPointerDown={onPointerDown} />
}

/** visible on screen AND tab visible */
function useStageVisible(ref: React.RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true)
  const [tabVisible, setTabVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([en]) => setInView(!!en?.isIntersecting), { rootMargin: '80px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  useEffect(() => {
    const on = () => setTabVisible(!document.hidden)
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return inView && tabVisible
}
