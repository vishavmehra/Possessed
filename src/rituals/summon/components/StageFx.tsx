/**
 * The ritual behind the specimen: LabStage (opaque, with its PostFX) + circle + smoke + motes. Decorative only:
 * aria-hidden via LabStage's img role label, never blocks the flow. WebGL missing or an FX crash -> SVG ring.
 * Ownership: the circle's progress is tweened HERE per phase; puff + burst are owned by useLiftOff.
 */
import { Component, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import gsap from 'gsap'
import { EctoParticles, LabStage, RitualCircle, Smoke, SUMMON_CAMERA, type EctoHandle, type FxHandle } from '@/components/fx3d'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import type { Phase } from '../state/machine'

export interface StageFxRefs {
  circle: RefObject<FxHandle | null>
  puff: RefObject<FxHandle | null>
  ecto: RefObject<EctoHandle | null>
}

/** floor circle seen from slightly above: the specimen "stands" at the circle centre (FLOOR_Y of the stage height) */
const CAMERA = SUMMON_CAMERA
export const FLOOR_Y = 0.76

const CIRCLE_TARGET: Record<Phase, number> = {
  intro: 0.8,
  camera: 0.85,
  review: 0.82,
  select: 0.82,
  isolating: 0.9,
  refine: 0.9,
  lifting: 0.9, // stays violet through the lift: ecto ignition arrives with the settle
  specimen: 1,
  saving: 1,
}

/** the Blender lever beside the circle is pulled from the lift-off until the next summon (the lab is powered) */
const LEVER_DOWN = new Set<Phase>(['lifting', 'specimen', 'saving'])

const SMOKE: Record<Phase, number> = {
  intro: 0.4,
  camera: 0.2,
  review: 0.3,
  select: 0.3,
  isolating: 0.45,
  refine: 0.4,
  lifting: 0.7,
  specimen: 0.6,
  saving: 0.6,
}

export function StageFx({ refs, phase, className }: { refs: StageFxRefs; phase: Phase; className?: string }) {
  const calm = useReducedMotion()
  const first = useRef(true)

  useEffect(() => {
    let t: gsap.core.Tween | null = null
    let raf = 0
    let tries = 0
    // the R3F children mount after the canvas is created: wait for the handle (max ~4 s), then tween
    const start = () => {
      const c = refs.circle.current
      if (!c) {
        if (tries++ < 240) raf = requestAnimationFrame(start)
        return
      }
      // intro: the circle draws itself (2.5 s); later phases ease toward their level
      const dur = calm ? 0.01 : first.current ? 2.5 : phase === 'lifting' ? 0.9 : 0.6
      first.current = false
      t = gsap.to(c, { progress: CIRCLE_TARGET[phase], duration: dur, ease: 'power1.inOut' })
    }
    start()
    return () => {
      cancelAnimationFrame(raf)
      t?.kill()
    }
  }, [phase, calm, refs.circle])

  return (
    <FxBoundary fallback={<RingFallback className={className} />}>
      <LabStage
        className={className}
        camera={CAMERA}
        parallax={0.35}
        fog={0.06}
        dressing={{ preset: 'summon', leverPulled: LEVER_DOWN.has(phase) }}
        fallback={<RingFallback className={className} />}
      >
        {/* the ignited (ecto) circle is capped once the specimen stands in it, so it never competes with the CTA */}
        <RitualCircle ref={refs.circle} radius={1.45} position={[0, 0.012, 0]} seed={3} intensity={phase === 'specimen' || phase === 'saving' ? 0.72 : 1} />
        <Smoke radius={1.7} height={1.4} size={0.85} count={34} seed={5} progress={SMOKE[phase]} intensity={0.55} />
        <Smoke ref={refs.puff} variant="puff" radius={1.5} height={2.1} size={1.0} count={26} position={[0, 0.8, 0]} seed={7} intensity={0.8} />
        <EctoParticles ref={refs.ecto} mode="burst" attractor={[0, 1.3, 0]} area={[2.2, 1.5, 2.2]} count={800} size={0.055} seed={9} />
        <EctoParticles mode="drift" emitter="floor" area={[2, 1.1, 2]} position={[0, 1.1, 0]} count={220} size={0.04} speed={0.7} progress={0.55} intensity={0.55} seed={2} />
      </LabStage>
    </FxBoundary>
  )
}

/** Decorative SVG ring used when WebGL is missing or the FX layer throws. Static, token colours only. */
export function RingFallback({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none relative h-full w-full bg-void', className)}>
      <svg viewBox="0 0 400 140" preserveAspectRatio="xMidYMax meet" className="absolute inset-x-0 bottom-[6%] mx-auto h-[38%] w-[88%] text-violet">
        <g fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.75">
          <ellipse cx="200" cy="70" rx="190" ry="58" />
          <ellipse cx="200" cy="70" rx="160" ry="47" strokeDasharray="3 7" />
          <ellipse cx="200" cy="70" rx="118" ry="34" />
        </g>
        <ellipse cx="200" cy="70" rx="70" ry="18" className="text-ecto" fill="currentColor" opacity="0.12" />
      </svg>
    </div>
  )
}

class FxBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    // decorative layer: the ritual continues without it
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
