/**
 * The GLB entrance door (desktop, WebGL, quality tier above low). Lazy chunk: three + R3F + postprocessing.
 * Any failure (fetch, parse, missing node names) reports through onFail and the page keeps the CSS door.
 */
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useAnimations, useGLTF } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { LabStage, type PostFXHandle } from '@/components/fx3d'
import { readToken } from '@/styles/tokens'
import { DOOR_CLIP, DOOR_GLB_URL, DOOR_NODES, doorCamera, validateDoor } from './doorNodes'

export interface DoorApi {
  /** 0 = closed, 1 = open (drives the DoorOpen clip time, portal light and glow) */
  setOpen: (t: number) => void
  /** 0..1 lamp power (flicker is written by the timeline) */
  setLamps: (v: number) => void
  /** one ~300 ms glitch pulse through PostFX (no-op on the low tier) */
  glitch: () => void
}

class Boundary extends Component<{ onFail: (why: string) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    this.props.onFail(error instanceof Error ? error.message : 'door model failed')
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

export default function DoorStage({ onReady, onFail }: { onReady: (api: DoorApi) => void; onFail: (why: string) => void }) {
  const cam = useMemo(() => doorCamera(), [])
  const post = useRef<PostFXHandle>(null)
  return (
    <div aria-hidden className="entrance-door-canvas absolute inset-0">
      <Boundary onFail={onFail}>
        <LabStage
          camera={{ position: cam.position, target: cam.target, fov: cam.fov }}
          parallax={0}
          fog={0.028}
          postfxRef={post}
          // NOTE: R3F mounts `fallback` as DOM children of <canvas>, so it must not run effects; WebGL was checked by the caller
          fallback={null}
        >
          <Suspense fallback={null}>
            <EntranceDoorModel post={post} onReady={onReady} onFail={onFail} />
          </Suspense>
        </LabStage>
      </Boundary>
    </div>
  )
}

function EntranceDoorModel({ post, onReady, onFail }: { post: React.RefObject<PostFXHandle | null>; onReady: (api: DoorApi) => void; onFail: (why: string) => void }) {
  const group = useRef<THREE.Group>(null!)
  const { scene, animations } = useGLTF(DOOR_GLB_URL)
  const { actions, mixer } = useAnimations(animations, group)
  const invalidate = useThree((s) => s.invalidate)

  useEffect(() => {
    const missing = validateDoor(scene, animations.map((a) => a.name))
    const action = actions[DOOR_CLIP]
    if (missing.length || !action) {
      console.warn(`[entrance] door GLB is missing ${missing.join(', ') || DOOR_CLIP}; using the CSS door`)
      onFail('missing nodes')
      return
    }
    const dur = action.getClip().duration
    action.setLoop(THREE.LoopOnce, 1)
    action.clampWhenFinished = true
    action.reset().play()
    action.paused = true
    action.time = 0
    mixer.update(0)

    const violet = new THREE.Color(readToken('--color-violet') || '#8b5cf6')
    const candy = new THREE.Color(readToken('--color-candy') || '#ff7a1a')
    const portal = scene.getObjectByName(DOOR_NODES.portalLight)!
    const portalLight = new THREE.PointLight(violet, 0.5, 10, 1.4)
    portal.add(portalLight)
    const spill = new THREE.SpotLight(violet, 0, 12, Math.PI / 5, 0.6, 1.2)
    spill.position.set(0, 0, 0)
    portal.add(spill)
    spill.target.position.set(0, -1.6, 4)
    portal.add(spill.target)

    const lamps: THREE.PointLight[] = []
    for (const name of [DOOR_NODES.lampL, DOOR_NODES.lampR, DOOR_NODES.lampArch]) {
      const node = scene.getObjectByName(name)
      if (!node) continue
      const l = new THREE.PointLight(candy, 0, 3.2, 2)
      node.add(l)
      lamps.push(l)
    }
    const fill = new THREE.HemisphereLight(0xf4efe6, 0x17141f, 0.95)
    scene.add(fill)

    // emissive parts of the portal plane ramp with the opening
    const glowMats: Array<{ m: THREE.MeshStandardMaterial; base: number }> = []
    scene.getObjectByName(DOOR_NODES.portalGlow)?.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const sm = m as THREE.MeshStandardMaterial
        if ('emissiveIntensity' in sm) glowMats.push({ m: sm, base: sm.emissiveIntensity || 1 })
      }
    })

    const api: DoorApi = {
      setOpen: (t) => {
        const k = Math.min(1, Math.max(0, t))
        action.time = k >= 1 ? dur : k * dur
        mixer.update(0)
        portalLight.intensity = 0.4 + 5 * k
        spill.intensity = 9 * k
        for (const g of glowMats) g.m.emissiveIntensity = g.base * (0.15 + 0.4 * k)
        invalidate()
      },
      setLamps: (v) => {
        for (const l of lamps) l.intensity = 1.1 * v
        invalidate()
      },
      glitch: () => {
        const p = post.current
        if (!p) return
        p.glitch = 0
        const t0 = performance.now()
        const step = () => {
          const e = (performance.now() - t0) / 300
          p.glitch = Math.min(1, e)
          if (e < 1) requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      },
    }
    api.setOpen(0)
    api.setLamps(0.25)
    onReady(api)
    return () => {
      portal.remove(portalLight, spill, spill.target)
      for (const l of lamps) l.parent?.remove(l)
      scene.remove(fill)
      action.stop()
    }
  }, [scene, animations, actions, mixer, invalidate, post, onReady, onFail])

  return <primitive ref={group} object={scene} />
}
