/**
 * /lab/fx compositions — one small R3F scene per effect plus the full ritual. Sandbox only: stand-in props
 * are the Blender lab GLBs, never presented as a creature.
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox, useGLTF, useTexture } from '@react-three/drei'
import { CanvasTexture, SRGBColorSpace, type Group, type Mesh } from 'three'
import {
  CutoutDissolve,
  EctoParticles,
  GhostTrail,
  SaltCircle,
  FX_COLORS,
  HoloFoilMaterial,
  Lightning,
  RitualCircle,
  ScanSweep,
  Smoke,
  StitchSeam,
  type EctoHandle,
  type FxHandle,
  type ParticleMode,
  type ScanHandle,
} from '@/components/fx3d'
import type { HoloPattern } from '@/engine/shaders/holoFoil'
import { useReducedMotion } from '@/state/session'

type V3 = [number, number, number]
export type FxSceneId =
  | 'ritual'
  | 'stitch'
  | 'exorcise'
  | 'circle'
  | 'smoke'
  | 'particles'
  | 'lightning'
  | 'seam'
  | 'salt'
  | 'dissolve'
  | 'trail'
  | 'holo'
  | 'scan'

export interface FxRefs {
  circle: RefObject<FxHandle | null>
  smoke: RefObject<FxHandle | null>
  puff: RefObject<FxHandle | null>
  ecto: RefObject<EctoHandle | null>
  bolt: RefObject<FxHandle | null>
  /** stitch ritual: charge arc + the two electrode strikes */
  arc: RefObject<FxHandle | null>
  boltL: RefObject<FxHandle | null>
  boltR: RefObject<FxHandle | null>
  seam: RefObject<FxHandle | null>
  salt: RefObject<FxHandle | null>
  dissolve: RefObject<FxHandle | null>
  holo: RefObject<FxHandle | null>
  scan: RefObject<ScanHandle | null>
}

export interface FxOptions {
  smoke: 'ambient' | 'puff'
  particles: ParticleMode
  lightning: 'strike' | 'arc'
  holo: HoloPattern
  cursed: boolean
  lock: number
}

export const SCENE_CAMERA: Record<FxSceneId, { position: V3; target: V3; fov?: number }> = {
  ritual: { position: [0, 2.1, 6.6], target: [0, 1.05, 0] },
  stitch: { position: [0, 2, 6.4], target: [0, 1.65, 0] },
  exorcise: { position: [0, 2.3, 5.2], target: [0, 0.9, 0] },
  circle: { position: [0, 5.2, 3.6], target: [0, 0, 0.2] },
  smoke: { position: [0, 1.8, 6.2], target: [0, 1.1, 0] },
  particles: { position: [0, 1.8, 6], target: [0, 1.2, 0] },
  lightning: { position: [0, 1.9, 6.2], target: [0, 1.5, 0] },
  seam: { position: [0, 1.3, 3.4], target: [0, 1.25, 0] },
  salt: { position: [0, 4.2, 3.2], target: [0, 0, 0.2] },
  dissolve: { position: [0, 1.3, 3.8], target: [0, 1.05, 0] },
  trail: { position: [0, 1.8, 5.4], target: [0, 1.4, 0] },
  holo: { position: [0, 1.5, 4.2], target: [0, 1.45, 0] },
  scan: { position: [0, 1.4, 5], target: [0, 1.25, 0] },
}

const PEDESTAL = '/assets/models/lab/prop-ritual-pedestal-v01.glb'
const JAR = '/assets/models/lab/prop-specimen-jar-v01.glb'
useGLTF.preload(PEDESTAL, false)
useGLTF.preload(JAR, false)

function Prop({ url, position, scale = 1 }: { url: string; position?: V3; scale?: number }) {
  const { scene } = useGLTF(url, false)
  const clone = useMemo(() => scene.clone(), [scene])
  return <primitive object={clone} position={position} scale={scale} />
}

/** pedestal + specimen jar, the shared stand-in (top of the jar ≈ y 1.98) */
function Specimen() {
  return (
    <>
      <Prop url={PEDESTAL} scale={1.3} />
      <Prop url={JAR} scale={1.3} position={[0, 0.83, 0]} />
    </>
  )
}

/** sample seamPath in the FusionCutPlan format (normalised to the fused cutout, y down) — not a real fusion */
const SAMPLE_SEAM_PATH = [
  { x: 0.02, y: 0.3 },
  { x: 0.24, y: 0.52 },
  { x: 0.48, y: 0.38 },
  { x: 0.72, y: 0.62 },
  { x: 0.98, y: 0.48 },
]
/** the stand-in "fused cutout" slab the seam is sewn onto */
const SLAB: [number, number] = [2.4, 1.6]

/** a Demo Crypt cutout (public/assets/demo), used to show the dissolve on a real alpha silhouette */
const DEMO_CUTOUT = '/assets/demo/sauce-boss.png'
useTexture.preload(DEMO_CUTOUT)

function useDemoCutout() {
  const tex = useTexture(DEMO_CUTOUT)
  tex.colorSpace = SRGBColorSpace
  return tex
}

function Slab({ y = 1.3 }: { y?: number }) {
  return (
    <mesh position={[0, y, -0.02]}>
      <planeGeometry args={SLAB} />
      <meshStandardMaterial color="#2b2638" roughness={0.85} metalness={0.05} />
    </mesh>
  )
}

function Electrode({ x }: { x: number }) {
  return (
    <>
      <mesh position={[x, 1.4, 0]}>
        <cylinderGeometry args={[0.05, 0.08, 2.8, 16]} />
        <meshStandardMaterial color="#3a3446" metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh position={[x, 2.85, 0]}>
        <sphereGeometry args={[0.11, 24, 16]} />
        <meshStandardMaterial color={FX_COLORS.candy} emissive={FX_COLORS.candy} emissiveIntensity={2} />
      </mesh>
    </>
  )
}

/** a wisp riding a lissajous loop; progress 0→1 = two laps (the trail follows it) */
function Wisp({ progress = 0, intensity }: { progress?: number; intensity: number }) {
  const wisp = useRef<Mesh>(null)
  useFrame(() => {
    const m = wisp.current
    if (!m) return
    const a = progress * Math.PI * 4
    m.position.set(Math.sin(a) * 1.6, 1.4 + Math.sin(a * 2) * 0.55, Math.cos(a) * 0.6)
  })
  return (
    <>
      <mesh ref={wisp}>
        <sphereGeometry args={[0.07, 20, 14]} />
        <meshBasicMaterial color={FX_COLORS.ecto} toneMapped={false} />
      </mesh>
      <GhostTrail target={wisp} intensity={intensity} />
    </>
  )
}

function Exorcise({ refs, progress, intensity, seed }: { refs: FxRefs; progress?: number; intensity: number; seed: number }) {
  const map = useDemoCutout()
  return (
    <>
      <SaltCircle ref={refs.salt} radius={1.5} position={[0, 0.012, 0]} progress={progress} intensity={intensity} seed={seed} />
      <CutoutDissolve ref={refs.dissolve} map={map} width={0.85} position={[0, 0.98, 0]} progress={progress} intensity={intensity} seed={seed} />
      <EctoParticles ref={refs.ecto} mode="burst" attractor={[0, 1, 0]} area={[1.6, 1.4, 1.6]} count={700} size={0.05} seed={seed} intensity={intensity} />
    </>
  )
}

/** silhouette of the jar in the scan frame's uv space, standing in for a real segmentation mask */
function useJarMask() {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 352
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    const body = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath()
      g.roundRect(x, y, w, h, r)
      g.fill()
    }
    body(58, 70, 140, 236, 28) // jar body
    body(70, 52, 116, 26, 6) // lid
    body(50, 300, 156, 16, 4) // base
    const t = new CanvasTexture(c)
    t.colorSpace = SRGBColorSpace
    return t
  }, [])
  useEffect(() => () => tex.dispose(), [tex])
  return tex
}

function DissolveOnly({ refs, progress, intensity, seed }: { refs: FxRefs; progress?: number; intensity: number; seed: number }) {
  const map = useDemoCutout()
  return <CutoutDissolve ref={refs.dissolve} map={map} width={0.95} position={[0, 1.15, 0]} progress={progress} intensity={intensity} seed={seed} />
}

function TiltingCard({ refs, progress, intensity, seed, pattern, cursed }: { refs: FxRefs; progress?: number; intensity: number; seed: number; pattern: HoloPattern; cursed: boolean }) {
  const card = useRef<Group>(null)
  const calm = useReducedMotion()
  useFrame(({ clock, pointer }) => {
    const g = card.current
    if (!g) return
    const t = calm ? 0 : clock.elapsedTime
    g.rotation.y = Math.sin(t * 0.6) * 0.45 + pointer.x * 0.35
    g.rotation.x = Math.sin(t * 0.43) * 0.12 - pointer.y * 0.25
  })
  return (
    <group ref={card} position={[0, 1.45, 0]}>
      <RoundedBox args={[1.5, 2.1, 0.03]} radius={0.07} smoothness={4}>
        <HoloFoilMaterial ref={refs.holo} progress={progress} intensity={intensity} seed={seed} pattern={pattern} cursed={cursed} />
      </RoundedBox>
    </group>
  )
}

export function FxScene({
  id,
  refs,
  progress,
  intensity,
  seed,
  options,
}: {
  id: FxSceneId
  refs: FxRefs
  /** undefined in the ritual scene: the GSAP master timeline owns every handle there */
  progress?: number
  intensity: number
  seed: number
  options: FxOptions
}) {
  const mask = useJarMask()
  switch (id) {
    case 'ritual':
      return (
        <>
          <Specimen />
          <RitualCircle ref={refs.circle} radius={2.3} position={[0, 0.012, 0]} seed={seed} intensity={intensity} />
          <Smoke ref={refs.smoke} radius={1.7} height={1.9} size={1.5} seed={seed + 3} intensity={intensity} />
          <Smoke ref={refs.puff} variant="puff" radius={1.6} height={2.2} size={1.4} position={[0, 0.85, 0]} seed={seed + 7} intensity={intensity} />
          <EctoParticles ref={refs.ecto} mode="burst" attractor={[0, 1.45, 0]} area={[2.4, 1.6, 2.4]} count={900} size={0.06} seed={seed} intensity={intensity} />
          <EctoParticles mode="drift" emitter="floor" area={[2, 1.2, 2]} position={[0, 1.2, 0]} count={260} size={0.04} speed={0.8} progress={0.6} intensity={0.6 * intensity} seed={seed + 1} />
          <Lightning ref={refs.bolt} from={[-2.2, 4.4, -1.1]} to={[0, 1.99, 0]} seed={seed + 11} intensity={intensity} />
        </>
      )
    case 'stitch':
      return (
        <>
          <Electrode x={-1.9} />
          <Electrode x={1.9} />
          <Slab y={1.4} />
          <group position={[0, 1.4, 0]}>
            <StitchSeam ref={refs.seam} seamPath={SAMPLE_SEAM_PATH} frame={SLAB} intensity={intensity} seed={seed} />
          </group>
          <Lightning ref={refs.arc} mode="arc" from={[-1.9, 2.85, 0]} to={[1.9, 2.85, 0]} seed={seed + 2} intensity={0.7 * intensity} width={0.035} />
          <Lightning ref={refs.boltL} from={[-1.9, 2.85, 0]} to={[-0.7, 1.5, 0.05]} seed={seed + 5} intensity={intensity} />
          <Lightning ref={refs.boltR} from={[1.9, 2.85, 0]} to={[0.6, 1.3, 0.05]} seed={seed + 9} intensity={intensity} />
          <Smoke ref={refs.puff} variant="puff" radius={1.8} height={1.6} size={1.3} position={[0, 0.5, 0.3]} seed={seed + 7} intensity={intensity} />
          <EctoParticles ref={refs.ecto} mode="burst" attractor={[0, 1.4, 0.1]} area={[2.2, 1.4, 1.2]} count={700} size={0.05} seed={seed} intensity={intensity} />
        </>
      )
    case 'exorcise':
      return <Exorcise refs={refs} intensity={intensity} seed={seed} />
    case 'salt':
      return <SaltCircle ref={refs.salt} radius={2} position={[0, 0.012, 0]} progress={progress} intensity={intensity} seed={seed} />
    case 'dissolve':
      return <DissolveOnly refs={refs} progress={progress} intensity={intensity} seed={seed} />
    case 'trail':
      return (
        <>
          <Specimen />
          <Wisp progress={progress} intensity={intensity} />
        </>
      )
    case 'circle':
      return <RitualCircle ref={refs.circle} radius={2.4} position={[0, 0.012, 0]} progress={progress} intensity={intensity} seed={seed} />
    case 'smoke':
      return (
        <>
          <Specimen />
          {options.smoke === 'ambient' ? (
            <Smoke ref={refs.smoke} radius={1.8} height={2.2} size={1.5} progress={progress} intensity={intensity} seed={seed} />
          ) : (
            <Smoke ref={refs.smoke} variant="puff" radius={1.7} height={2.3} size={1.5} position={[0, 0.85, 0]} progress={progress} intensity={intensity} seed={seed} />
          )}
        </>
      )
    case 'particles':
      return (
        <EctoParticles
          key={options.particles}
          ref={refs.ecto}
          mode={options.particles}
          attractor={options.particles === 'burst' ? [0, 1.2, 0] : [0, 0, 0]}
          area={options.particles === 'burst' ? [2.6, 1.6, 2.6] : [1.8, 1.3, 1.4]}
          position={options.particles === 'burst' ? [0, 0, 0] : [0, 1.3, 0]}
          emitter={options.particles === 'drift' ? 'floor' : 'volume'}
          count={1200}
          size={0.06}
          progress={progress}
          intensity={intensity}
          seed={seed}
        />
      )
    case 'lightning':
      return (
        <>
          <mesh position={[-1.9, 1.4, 0]}>
            <cylinderGeometry args={[0.05, 0.08, 2.8, 16]} />
            <meshStandardMaterial color="#3a3446" metalness={0.8} roughness={0.35} />
          </mesh>
          <mesh position={[-1.9, 2.85, 0]}>
            <sphereGeometry args={[0.11, 24, 16]} />
            <meshStandardMaterial color={FX_COLORS.candy} emissive={FX_COLORS.candy} emissiveIntensity={2} />
          </mesh>
          <Specimen />
          <Lightning
            key={options.lightning}
            ref={refs.bolt}
            mode={options.lightning}
            from={[-1.9, 2.85, 0]}
            to={[0, 1.99, 0]}
            progress={progress}
            intensity={intensity}
            seed={seed}
          />
        </>
      )
    case 'seam':
      return (
        <>
          <mesh position={[0, 1.3, -0.02]}>
            <planeGeometry args={[3.2, 1.6]} />
            <meshStandardMaterial color="#2b2638" roughness={0.85} metalness={0.05} />
          </mesh>
          <group position={[0, 1.3, 0]}>
            <StitchSeam ref={refs.seam} seamPath={SAMPLE_SEAM_PATH} frame={[3.2, 1.6]} progress={progress} intensity={intensity} seed={seed} />
          </group>
        </>
      )
    case 'holo':
      return <TiltingCard refs={refs} progress={progress} intensity={intensity} seed={seed} pattern={options.holo} cursed={options.cursed} />
    case 'scan':
      return (
        <>
          <Prop url={JAR} scale={1.6} position={[0, 0.1, -0.35]} />
          <ScanSweep ref={refs.scan} width={1.6} height={2.2} position={[0, 1.2, 0.2]} progress={progress} lock={options.lock} intensity={intensity} mask={mask} />
        </>
      )
  }
}
