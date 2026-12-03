/**
 * LabDressing — the Blender lab kit as scene dressing (docs/_handoff/BLENDER-LAB.md): backdrop room, candle and lamp
 * clusters, crypt shelves with specimen jars, the ritual pedestal and the standalone lever. Placement, caps and the
 * flicker curves live in dressingModel.ts (pure, tested); this file only mounts them.
 *
 * Mount it inside any Canvas that already has the lab lighting (LabStage does it for you via its `dressing` prop):
 *   <LabStage dressing="summon" /> · <LabStage dressing={{ preset: 'summon', leverPulled }} />
 *
 * House rules it follows:
 *  - GLBs are fetched only when the dressing mounts (useGLTF, one Suspense boundary per prop, so a slow or missing file
 *    never hides the ritual) and a crash in here is swallowed: the stage is decoration, never a dependency.
 *  - The lowest quality tier and the no-WebGL fallback never get here (quality.dressing === 'none').
 *  - useGLTF caches the parsed scene, so a prop never touches the cached materials: each instance clones its own,
 *    shares the geometry and disposes the clones on unmount.
 *  - Real lights are mounted from the first frame (at zero intensity) so a GLB arriving late never recompiles shaders.
 *  - Life: candle flicker, lamp hum and sway, and one lever pull. Reduced motion holds a resting value and snaps the
 *    lever. Everything lights up from the dark over about a second, like the lab waking.
 */
import { Component, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { AnimationMixer, LoopOnce, MeshLambertMaterial, type AnimationAction, type Material, type Mesh, type MeshStandardMaterial, type PointLight } from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS } from '@/engine/shaders/glsl'
import { useQualityTier } from './quality'
import { OffscreenScene, compileAhead } from './compileAhead'
import { KIT_URL, dressingPlan, flameFlicker, lampHum, lampSway, revealStep, type DressingPreset, type Prop, type PropKind, type V3 } from './dressingModel'

export interface LabDressingProps {
  preset: DressingPreset
  /** the standalone lever (Summon): true plays LeverPull, false rewinds it */
  leverPulled?: boolean
}

/** flames and bulbs ignore the kit-wide glow: they are the only things in the lab meant to bloom (emissive intensity) */
const FLAME_EMISSIVE = 2.2
const BULB_EMISSIVE = 1.7

interface Look {
  dim: number
  glow: number
}

type Shaded = MeshStandardMaterial | MeshLambertMaterial

interface Skin {
  mat: Shaded
  r: number
  g: number
  b: number
  emissive: number
  lit: boolean
}

/**
 * A private copy of a cached GLB: shared geometry, cloned materials we may dim, pulse and dispose.
 * `apply` writes albedo = base x dim x reveal and emissive = base x glow x reveal; materials the caller animates itself
 * are passed by name with an absolute emissive intensity, e.g. apply({ flame: 1.9 }).
 */
function useCopy(url: string, look: Look, reveal: RefObject<number>, cheap = false) {
  // plain GLBs (no Draco): `false` keeps the loader from ever reaching for the decoder CDN
  const { scene, animations } = useGLTF(url, false)
  const copy = useMemo(() => {
    const root = scene.clone(true)
    const mats = new Map<Material, Shaded>()
    const skins: Skin[] = []
    const swap = (src: Material) => {
      let c = mats.get(src)
      if (!c) {
        const o = src as MeshStandardMaterial
        // cheap: diffuse-only lighting for the big back wall (PBR on a stage-filling mesh cost about 4 ms on an iGPU)
        c = cheap
          ? new MeshLambertMaterial({ name: o.name, color: o.color, emissive: o.emissive, emissiveIntensity: o.emissiveIntensity, vertexColors: o.vertexColors, transparent: o.transparent, opacity: o.opacity, side: o.side, depthWrite: o.depthWrite })
          : (o.clone() as MeshStandardMaterial)
        // a metal has almost no diffuse term under PBR: without this the steel floor would turn pale as a Lambert surface
        if (cheap) c.color.multiplyScalar(1 - 0.85 * o.metalness)
        mats.set(src, c)
        skins.push({ mat: c, r: c.color.r, g: c.color.g, b: c.color.b, emissive: c.emissiveIntensity, lit: c.emissive.r + c.emissive.g + c.emissive.b > 0 })
      }
      return c
    }
    root.traverse((o) => {
      const m = o as Mesh
      if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material)
    })
    return { root, skins, mats }
  }, [scene, cheap])
  useEffect(() => () => copy.mats.forEach((m) => m.dispose()), [copy])

  // Compile the shaders in the background (KHR_parallel_shader_compile) BEFORE the kit enters the scene, so the arrival
  // of a GLB is never one long frame: measured about 600 ms of link time in a single frame without this.
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const stage = useThree((s) => s.scene)
  const offscreen = useContext(OffscreenScene)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    compileAhead(gl, copy.root, camera, stage, offscreen)
      .catch(() => undefined) // not compiled ahead is fine: it compiles on the first frame instead
      .finally(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [gl, camera, stage, copy, offscreen])

  const lastReveal = useRef(-1)
  const apply = (extra?: Record<string, number>) => {
    const rv = reveal.current ?? 1
    const k = look.dim * rv
    for (const s of copy.skins) {
      s.mat.color.setRGB(s.r * k, s.g * k, s.b * k)
      if (s.lit) {
        const own = extra?.[s.mat.name]
        s.mat.emissiveIntensity = (own ?? s.emissive * look.glow) * rv
      }
    }
    lastReveal.current = rv
  }
  // first paint: already at the current reveal level, never a full-bright flash (layout effect = before the next frame)
  useLayoutEffect(() => apply(), [copy, look.dim, look.glow]) // eslint-disable-line react-hooks/exhaustive-deps -- apply is a closure over copy and look
  return { root: copy.root, animations, apply, lastReveal, ready }
}

// ---------------------------------------------------------------------------------------------------------------
// Props

interface PlacedProps {
  prop: Prop
  look: Look
  reveal: MutableRefObject<number>
  seed: number
  calm: boolean
  leverPulled: boolean
}

function Placed(p: PlacedProps) {
  const { prop, look, reveal, seed, calm } = p
  const copy = useCopy(KIT_URL[prop.kind], look, reveal)
  const lever = useRef<{ mixer: AnimationMixer; action: AnimationAction } | null>(null)
  const first = useRef(true)

  // the lever: one clip, play forward to pull, backward to reset; reduced motion snaps to the end state
  useEffect(() => {
    if (prop.kind !== 'lever') return
    const clip = copy.animations.find((c) => c.name === 'LeverPull') ?? copy.animations[0]
    if (!clip) return
    const mixer = new AnimationMixer(copy.root)
    const action = mixer.clipAction(clip)
    action.setLoop(LoopOnce, 1)
    action.clampWhenFinished = true
    action.play()
    action.paused = true
    action.time = 0
    mixer.update(0)
    lever.current = { mixer, action }
    first.current = true
    return () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(copy.root)
      lever.current = null
    }
  }, [prop.kind, copy.animations, copy.root])
  useEffect(() => {
    const l = lever.current
    if (!l) return
    const end = l.action.getClip().duration
    if (calm || first.current) {
      l.action.time = p.leverPulled ? end : 0
      l.action.paused = true
      l.mixer.update(0)
    } else {
      l.action.paused = false
      l.action.timeScale = p.leverPulled ? 1 : -1
      if (p.leverPulled && l.action.time >= end) l.action.time = 0
      if (!p.leverPulled && l.action.time <= 0) l.action.time = end
      l.action.play()
    }
    first.current = false
  }, [p.leverPulled, calm])

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    if (prop.kind === 'candle') {
      copy.apply({ flame: FLAME_EMISSIVE * flameFlicker(t, seed, calm) })
    } else if (prop.kind === 'lamp') {
      copy.apply({ bulb: BULB_EMISSIVE * lampHum(t, seed, calm) })
      copy.root.rotation.z = lampSway(t, seed, calm)
    } else if (copy.lastReveal.current !== reveal.current) {
      copy.apply()
    }
    lever.current?.mixer.update(dt)
  })

  return copy.ready ? <primitive object={copy.root} position={prop.position} rotation-y={prop.rotationY ?? 0} scale={prop.scale ?? 1} /> : null
}

function Backdrop({ at, yaw, look, reveal }: { at: V3; yaw: number; look: Look; reveal: MutableRefObject<number> }) {
  const copy = useCopy(KIT_URL.backdrop, look, reveal, true)
  useFrame(() => {
    if (copy.lastReveal.current !== reveal.current) copy.apply()
  })
  return copy.ready ? <primitive object={copy.root} position={at} rotation-y={yaw} /> : null
}

// ---------------------------------------------------------------------------------------------------------------
// Real light: one per candle cluster (flame_1) or lamp cluster (bulb_1), capped by the plan

const LIGHT: Partial<Record<PropKind, { offset: V3; color: string; intensity: number; distance: number }>> = {
  candle: { offset: [0.02, 0.62, 0.12], color: FX_COLORS.candy, intensity: 3.4, distance: 5.2 },
  lamp: { offset: [0, -1.18, 0.05], color: '#ffe2b0', intensity: 6.5, distance: 7 },
}

function Glow({ prop, reveal, seed, calm }: { prop: Prop; reveal: MutableRefObject<number>; seed: number; calm: boolean }) {
  const ref = useRef<PointLight>(null)
  const def = LIGHT[prop.kind]
  useFrame(({ clock }) => {
    if (!ref.current || !def) return
    const t = clock.elapsedTime
    ref.current.intensity = def.intensity * reveal.current * (prop.kind === 'candle' ? flameFlicker(t, seed, calm) : lampHum(t, seed, calm))
  })
  if (!def) return null
  const s = prop.scale ?? 1
  const [ox, oy, oz] = def.offset
  return <pointLight ref={ref} position={[prop.position[0] + ox * s, prop.position[1] + oy * s, prop.position[2] + oz * s]} color={def.color} intensity={0} distance={def.distance} decay={2} />
}

// ---------------------------------------------------------------------------------------------------------------

/** the soft violet wash on the back wall (Ghost Violet, the lab's back light) */
function Wash({ at, intensity, reveal }: { at: V3; intensity: number; reveal: MutableRefObject<number> }) {
  const ref = useRef<PointLight>(null)
  useFrame(() => {
    if (ref.current) ref.current.intensity = intensity * reveal.current
  })
  return <pointLight ref={ref} position={at} color="#c9b6ff" intensity={0} distance={14} decay={2} />
}

class DressingBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    // decorative layer: a missing or broken GLB must never take the ritual down
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function Scene({ preset, leverPulled }: Required<LabDressingProps>) {
  const calm = useReducedMotion()
  const level = useQualityTier().dressing
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  // a 5 % aspect bucket: dragging the window never rebuilds the plan on every pixel
  const bucket = Math.round((width / Math.max(1, height)) * 20)
  const plan = useMemo(() => dressingPlan(preset, level, bucket / 20, width), [preset, level, bucket, width < 520]) // eslint-disable-line react-hooks/exhaustive-deps -- width only matters through the compact flag
  const reveal = useRef(calm ? 1 : 0)
  useFrame((_, dt) => {
    if (reveal.current < 1) reveal.current = revealStep(reveal.current, dt, calm)
  })
  const look = useMemo<Look>(() => ({ dim: plan?.dim ?? 0, glow: plan?.glow ?? 0 }), [plan?.dim, plan?.glow])
  if (!plan) return null
  return (
    <group name="lab-dressing">
      <Wash at={plan.wash.position} intensity={plan.wash.intensity} reveal={reveal} />
      {plan.props.map((p, i) => (p.light ? <Glow key={`l${i}`} prop={p} reveal={reveal} seed={i + 1} calm={calm} /> : null))}
      <Suspense fallback={null}>
        <Backdrop at={plan.backdrop.position} yaw={plan.backdrop.yaw} look={look} reveal={reveal} />
      </Suspense>
      {plan.props.map((p, i) => (
        <Suspense key={`${p.kind}${i}`} fallback={null}>
          <Placed prop={p} look={look} reveal={reveal} seed={i + 1} calm={calm} leverPulled={leverPulled} />
        </Suspense>
      ))}
    </group>
  )
}

export function LabDressing({ preset, leverPulled = false }: LabDressingProps) {
  return (
    <DressingBoundary>
      <Scene preset={preset} leverPulled={leverPulled} />
    </DressingBoundary>
  )
}
