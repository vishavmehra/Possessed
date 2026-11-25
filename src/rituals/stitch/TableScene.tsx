/**
 * The operating table scene (inside LabStage's Canvas): the Blender table GLB, the two living parents on the
 * platforms, the fused body (clean cutout + the real StitchSeam, then the baked cutout), and every FX mounted up
 * front at progress 0 (shader compile before the sequence). Nothing here animates by itself: the page's GSAP
 * master timeline drives the rig; useFrame only runs the creatures' animators and the lever clip time.
 */
import { Component, Suspense, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import { LoopOnce, type Group, type Material, type MeshStandardMaterial, type Object3D, type SpotLight } from 'three'
import { EctoParticles, Lightning, Smoke, StitchSeam, FX_COLORS, type FxHandle } from '@/components/fx3d'
import { CreatureView } from '@/engine/creature/CreatureView'
import { createAnimator } from '@/engine/rig/animator'
import { motionFor } from '@/engine/rig/motion'
import { TABLE_NODES, seamCentroid } from '@/engine/fusion/table'
import type { FusionResult } from '@/engine/fusion/runFusion'
import type { SlotId, Specimen } from './model'
import { GLOW_REST, LAMP_REST, glowFor, restTable, type Rig, type V3 } from './timeline'

export const TABLE_URL = '/assets/models/lab/env-operating-table-v01.glb'
useGLTF.preload(TABLE_URL)
/** Tesla coils + overhead rods, authored at the table's origin (BLENDER-LAB.md section 3) */
export const MACHINE_URL = '/assets/models/lab/env-fusion-machinery-v01.glb'
useGLTF.preload(MACHINE_URL)

const FOCUS = TABLE_NODES.seam_focus
/** the woken hybrid's size cap (world units, content height / width): the payoff outsizes both parents */
export const HERO_HEIGHT = 0.9
export const HERO_WIDTH = 1.25
/** machinery emitter empties in glTF world space (BLENDER-LAB.md section 3, validated against the table by validate_lab.py) */
export const MACHINE_NODES: Record<'emitter_coil_A' | 'emitter_coil_B' | 'emitter_rod_L' | 'emitter_rod_C' | 'emitter_rod_R', V3> = {
  emitter_coil_A: [-2.15, 4.14, -1.85],
  emitter_coil_B: [2.15, 4.14, -1.85],
  emitter_rod_L: [-0.781, 3.597, -1.645],
  emitter_rod_C: [0, 3.578, -1.63],
  emitter_rod_R: [0.781, 3.597, -1.645],
}

/* ───────────── GLB error boundary (falls back to the flat stage, never an error screen) ───────────── */

class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onError()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/* ───────────── the fusion machinery (Tesla coils + overhead rods, behind the table) ───────────── */

function FusionMachinery({ rig, reduced }: { rig: Rig; reduced: boolean }) {
  const { scene, nodes, materials } = useGLTF(MACHINE_URL)
  const parts = useMemo(() => {
    const n = nodes as Record<string, Object3D | undefined>
    const ecto = (materials as Record<string, Material | undefined>).ecto
    const glow = ecto && 'emissiveIntensity' in ecto ? (ecto as MeshStandardMaterial) : null
    return { rings: [n.ring_A, n.ring_B].filter((o): o is Object3D => !!o), glow, base: glow?.emissiveIntensity ?? 1 }
  }, [nodes, materials])
  // the GLB scene is cached by useGLTF: put the shared material back when the screen leaves
  useEffect(() => () => void (parts.glow && (parts.glow.emissiveIntensity = parts.base)), [parts])
  useFrame(({ clock }) => {
    const c = Math.min(1, Math.max(0, rig.machine.charge))
    const t = clock.elapsedTime
    if (parts.glow) parts.glow.emissiveIntensity = parts.base * (GLOW_REST + 2.4 * c + (reduced ? 0 : 0.5 * c * Math.sin(t * 23)))
    for (const r of parts.rings) {
      r.scale.setScalar(reduced ? 1 : 1 + 0.07 * c * Math.sin(t * (4 + 10 * c)))
      if (!reduced) r.rotation.y += 0.002 + 0.06 * c
    }
  })
  return <primitive object={scene} />
}

/* ───────────── the table ───────────── */

function OperatingTable({ rig, onReady }: { rig: Rig; onReady: () => void }) {
  const root = useRef<Group>(null)
  const { scene, animations, nodes, materials } = useGLTF(TABLE_URL)
  const { actions } = useAnimations(animations, root)
  const light = useRef<SpotLight>(null)
  // the table's ecto emissives (crossbars, rings, rails, bucket) dim at rest and charge with the machine
  const ecto = useMemo(() => {
    const m = (materials as Record<string, Material | undefined>).ecto
    const glow = m && 'emissiveIntensity' in m ? (m as MeshStandardMaterial) : null
    return { glow, base: glow?.emissiveIntensity ?? 1 }
  }, [materials])
  // the GLB scene is cached by useGLTF: put the shared material back when the screen leaves
  useEffect(() => () => void (ecto.glow && (ecto.glow.emissiveIntensity = ecto.base)), [ecto])

  useLayoutEffect(() => {
    const n = nodes as Record<string, Object3D | undefined>
    rig.clampA = n.clamps_A ?? null
    rig.clampB = n.clamps_B ?? null
    rig.lamp = n.lamp ?? null
    rig.idle = n.indicator_idle ?? null
    rig.live = n.indicator_live ?? null
    rig.lampLight = light.current
    const lever = actions.LeverPull
    if (lever) {
      lever.setLoop(LoopOnce, 1)
      lever.clampWhenFinished = true
      lever.play()
      lever.paused = true
    }
    restTable(rig)
    onReady()
    return () => {
      rig.clampA = rig.clampB = rig.lamp = rig.idle = rig.live = null
      rig.lampLight = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, actions, rig])

  useFrame(() => {
    const lever = actions.LeverPull
    if (lever) lever.time = Math.min(1, Math.max(0, rig.lever.t)) * lever.getClip().duration
    if (ecto.glow) ecto.glow.emissiveIntensity = ecto.base * glowFor(rig.machine.charge)
  })

  const target = useMemo(() => {
    const o = scene.getObjectByName('seam_focus')
    return o ?? null
  }, [scene])

  return (
    <>
      <primitive ref={root} object={scene} />
      {/* the hanging lamp: a low candle at rest, flickers on with the power beat */}
      <spotLight ref={light} position={[0, 2.25, -0.05]} angle={0.62} penumbra={0.7} intensity={LAMP_REST} distance={5} decay={1.6} color={FX_COLORS.bone} target={target ?? undefined} />
    </>
  )
}

/**
 * A CreatureView owned by an effect (StrictMode-safe: CreatureView.dispose() also detaches it from its parent, so a
 * view created in useMemo and disposed by a strict double-effect would vanish from the scene).
 */
function useView(make: (() => CreatureView) | null, deps: unknown[]): CreatureView | null {
  const [view, setView] = useState<CreatureView | null>(null)
  useEffect(() => {
    if (!make) {
      setView(null)
      return
    }
    let v: CreatureView | null = null
    try {
      v = make()
    } catch {
      v = null
    }
    setView(v)
    return () => v?.dispose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return view
}

/* ───────────── a parent on its platform ───────────── */

interface SlotProps {
  rig: Rig
  id: SlotId
  spec: Specimen
  image: HTMLImageElement
  reduced: boolean
  midnight: boolean
}

function SlotCreature({ rig, id, spec, image, reduced, midnight }: SlotProps) {
  const outer = useRef<Group>(null)
  const pop = useRef<Group>(null)
  const { creature, product } = spec
  const view = useView(() => new CreatureView({ image, faceAnchor: product.faceAnchor, appearance: creature.appearance, quality: 'low' }), [image, product.id])
  const animator = useMemo(
    () => createAnimator({ seed: creature.id, motion: motionFor(creature.personalityCardId, creature.sliders), eyeStyle: creature.appearance.eyeStyle, mouthStyle: creature.appearance.mouthStyle }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [creature.id],
  )
  // ~0.56 m tall, never wider than the platform
  const S = view ? Math.min(0.56, 0.62 / view.size.width) : 0.56

  useLayoutEffect(() => {
    const s = rig.slots[id]
    const g = outer.current
    s.group = g
    s.pop = pop.current
    g?.position.set(...s.base)
    return () => {
      if (s.group === g) {
        s.group = null
        s.pop = null
      }
    }
  }, [rig, id])

  const t0 = useRef(performance.now())
  useFrame(({ pointer }) => {
    // gaze: toward the pointer, biased toward the other platform (they eye each other)
    const look = { x: Math.max(-1, Math.min(1, pointer.x * 0.7 + (id === 'A' ? 0.35 : -0.35))), y: Math.max(-1, Math.min(1, -pointer.y * 0.5)) }
    const pose = animator.update(performance.now() - t0.current, {
      pointer: look,
      emotion: rig.slots[id].emotion,
      awake: true,
      cursed: midnight || creature.cursedVariant,
      reducedMotion: reduced,
    })
    view?.setPose(pose)
  })

  return (
    <group ref={outer} scale={S}>
      <group ref={pop}>{view && <primitive object={view} />}</group>
    </group>
  )
}

/* ───────────── the fused creature ───────────── */

interface BodyProps {
  rig: Rig
  result: FusionResult
  reduced: boolean
  midnight: boolean
  onReady: (fusionId: string) => void
}

function FusionBody({ rig, result, reduced, midnight, onReady }: BodyProps) {
  const group = useRef<Group>(null)
  const pop = useRef<Group>(null)
  const seamGroup = useRef<Group>(null)
  const { creature } = result

  const clean = useView(() => new CreatureView({ image: result.canvas, faceAnchor: result.faceAnchor, appearance: creature.appearance, quality: 'high' }), [result])

  // the baked cutout carries the closed stitches; swapped in under the burst smoke
  const [bakedImg, setBakedImg] = useState<ImageBitmap | null>(null)
  useEffect(() => {
    let live = true
    createImageBitmap(result.cutoutBlob).then(
      (b) => (live ? setBakedImg(b) : b.close()),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [result])
  const baked = useView(bakedImg ? () => new CreatureView({ image: bakedImg, faceAnchor: result.faceAnchor, appearance: creature.appearance, quality: 'high' }) : null, [bakedImg])

  // view-local space (CreatureView: x = (u - 0.5) * aspect, y = 1 - v, then (rig - pivot) / contentHeight)
  const geo = useMemo(() => {
    if (!clean) return null
    const { pivot, height: H } = clean.rig
    const aspect = clean.aspect
    // the hero: about 0.9 m tall (twice a parent), never wider than the slab
    const S = Math.min(HERO_HEIGHT, HERO_WIDTH / clean.size.width)
    const c = seamCentroid(result.seamPath)
    const lx = ((c.x - 0.5) * aspect - pivot.x) / H
    const ly = (1 - c.y - pivot.y) / H
    return {
      S,
      frame: [aspect / H, 1 / H] as [number, number],
      seamPos: [-pivot.x / H, (0.5 - pivot.y) / H, 0.02] as V3,
      lift: [-S * lx, FOCUS[1] - S * ly, 0] as V3,
      rest: [0, 1.0, 0.04] as V3,
    }
  }, [clean, result.seamPath])

  useLayoutEffect(() => {
    if (!clean || !geo) return
    const b = rig.body
    b.group = group.current
    b.pop = pop.current
    b.clean = clean
    b.seam = seamGroup.current
    b.lift = geo.lift
    b.rest = geo.rest
    b.stitchCount = result.stitches.length
    b.awake = 0
    b.swapped = false
    group.current?.position.set(...geo.lift)
    pop.current?.scale.setScalar(0.0001)
    clean.visible = true
    if (seamGroup.current) seamGroup.current.visible = true
    onReady(result.fusion.id)
    return () => {
      if (b.group === group.current) {
        b.group = b.pop = b.clean = b.baked = b.seam = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, clean, geo])

  useLayoutEffect(() => {
    const b = rig.body
    b.baked = baked
    if (!baked || !clean) return
    // arrived after the burst: swap now
    baked.visible = b.swapped
    if (b.swapped) {
      clean.visible = false
      if (seamGroup.current) seamGroup.current.visible = false
    }
  }, [baked, clean, rig])

  const seamRef = useCallback((h: FxHandle | null) => void (rig.fx.seam = h), [rig])
  const animator = useMemo(
    () => createAnimator({ seed: creature.id, motion: motionFor(creature.personalityCardId, creature.sliders), eyeStyle: creature.appearance.eyeStyle, mouthStyle: creature.appearance.mouthStyle }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [creature.id],
  )
  const t0 = useRef(performance.now())
  useFrame(({ pointer }) => {
    const b = rig.body
    const pose = animator.update(performance.now() - t0.current, {
      pointer: b.awake > 0.5 ? { x: pointer.x * 0.8, y: -pointer.y * 0.5 } : null,
      emotion: b.emotion,
      awake: b.awake > 0.5,
      cursed: midnight || creature.cursedVariant,
      reducedMotion: reduced,
    })
    clean?.setPose(pose)
    baked?.setPose(pose)
  })

  if (!clean || !geo) return null
  return (
    <group ref={group} scale={geo.S}>
      <group ref={pop}>
        <primitive object={clean} />
        {baked && <primitive object={baked} />}
        <group ref={seamGroup}>
          <StitchSeam
            ref={seamRef}
            seamPath={result.seamPath}
            frame={geo.frame}
            position={geo.seamPos}
            progress={0}
            spacing={0.085}
            stitchLength={0.13}
            thickness={0.016}
            needle={!reduced}
            seed={7}
          />
        </group>
      </group>
    </group>
  )
}

/* ───────────── scene root ───────────── */

export interface TableSceneProps {
  rig: Rig
  slotA: { spec: Specimen; image: HTMLImageElement } | null
  slotB: { spec: Specimen; image: HTMLImageElement } | null
  result: FusionResult | null
  reduced: boolean
  midnight: boolean
  onTableReady: () => void
  onTableError: () => void
  onBodyReady: (fusionId: string) => void
}

/** memoised: page-level beat, camera and bloom updates must not re-render the scene graph */
export const TableScene = memo(function TableScene({ rig, slotA, slotB, result, reduced, midnight, onTableReady, onTableError, onBodyReady }: TableSceneProps) {
  const A = TABLE_NODES.bolt_A
  const B = TABLE_NODES.bolt_B
  // STABLE ref callbacks: an inline arrow is detached (null) and re-attached on every render, and the post timeline
  // is built inside a commit, between those two calls, so it would capture null handles
  const refs = useMemo(
    () => ({
      arc: (h: FxHandle | null) => void (rig.fx.arc = h),
      boltA: (h: FxHandle | null) => void (rig.fx.boltA = h),
      boltB: (h: FxHandle | null) => void (rig.fx.boltB = h),
      puff: (h: FxHandle | null) => void (rig.fx.puff = h),
      ecto: (h: FxHandle | null) => void (rig.fx.ecto = h),
      coilA: (h: FxHandle | null) => void (rig.fx.coilA = h),
      coilB: (h: FxHandle | null) => void (rig.fx.coilB = h),
      rods: [0, 1, 2].map((i) => (h: FxHandle | null) => void (rig.fx.rods[i] = h)),
    }),
    [rig],
  )
  const M = MACHINE_NODES
  return (
    <>
      <SceneBoundary onError={onTableError}>
        <Suspense fallback={null}>
          <OperatingTable rig={rig} onReady={onTableReady} />
        </Suspense>
      </SceneBoundary>
      {/* the machinery is scenery: if it fails to load the table still works, so its boundary only drops it */}
      <SceneBoundary onError={() => undefined}>
        <Suspense fallback={null}>
          <FusionMachinery rig={rig} reduced={reduced} />
        </Suspense>
      </SceneBoundary>

      {slotA && <SlotCreature key={slotA.spec.creature.id} rig={rig} id="A" spec={slotA.spec} image={slotA.image} reduced={reduced} midnight={midnight} />}
      {slotB && <SlotCreature key={slotB.spec.creature.id} rig={rig} id="B" spec={slotB.spec} image={slotB.image} reduced={reduced} midnight={midnight} />}
      {result && <FusionBody key={result.fusion.id} rig={rig} result={result} reduced={reduced} midnight={midnight} onReady={onBodyReady} />}

      {/* every effect is mounted from the start at progress 0 (no shader-compile hitch mid-sequence) */}
      <Lightning ref={refs.arc} mode="arc" from={A} to={B} progress={0} width={0.035} seed={3} impact={false} />
      <Lightning ref={refs.boltA} mode="strike" from={A} to={FOCUS} progress={0} seed={11} restrikes={1} lightIntensity={30} />
      <Lightning ref={refs.boltB} mode="strike" from={B} to={FOCUS} progress={0} seed={29} restrikes={1} lightIntensity={30} />
      {/* machinery: coil tips feed the electrodes while charging; the overhead rods strike the seam at the merge */}
      <Lightning ref={refs.coilA} mode="arc" from={M.emitter_coil_A} to={A} progress={0} width={0.03} seed={41} impact={false} />
      <Lightning ref={refs.coilB} mode="arc" from={M.emitter_coil_B} to={B} progress={0} width={0.03} seed={43} impact={false} />
      <Lightning ref={refs.rods[0]} mode="strike" from={M.emitter_rod_L} to={FOCUS} progress={0} width={0.03} seed={51} restrikes={0} impact={false} />
      <Lightning ref={refs.rods[1]} mode="strike" from={M.emitter_rod_C} to={FOCUS} progress={0} width={0.04} seed={53} restrikes={1} lightIntensity={18} />
      <Lightning ref={refs.rods[2]} mode="strike" from={M.emitter_rod_R} to={FOCUS} progress={0} width={0.03} seed={57} restrikes={0} impact={false} />
      <Smoke ref={refs.puff} variant="puff" position={[0, 1.05, 0.05]} radius={0.45} height={1.3} size={0.75} count={18} progress={0} seed={5} />
      <EctoParticles ref={refs.ecto} mode="burst" count={520} area={[0.95, 0.95, 0.95]} position={FOCUS} progress={0} size={0.035} seed={13} />
    </>
  )
})
