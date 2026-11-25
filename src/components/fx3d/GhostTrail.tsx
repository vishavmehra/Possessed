/**
 * GhostTrail — an ectoplasm trail behind any moving Object3D (CLAUDE.md §4.10 ectoplasm trail, §4.6 "creature
 * attempts to escape the screen"). One camera-facing ribbon, tapered and fading toward the tail, bright core.
 * The target's world position is sampled once per frame into a fixed ring buffer (TrailBuffer); vertex data is
 * rewritten in place — no per-frame allocation. When the target stops, the trail catches up and fades out.
 * Rendered in world space (independent of where the component sits in the tree). Reduced motion: hidden.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type RefObject, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  type Mesh,
  ShaderMaterial,
  Vector3,
  type ColorRepresentation,
  type Object3D,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT } from '@/engine/shaders/glsl'
import { TrailBuffer, trailDirections } from '@/engine/particles/trail'
import { uniformHandle, useUniformProp } from './handle'

export interface GhostTrailHandle {
  /** brightness multiplier, 0 hides the trail */
  intensity: number
}

export interface GhostTrailProps {
  /** the object to follow (its world position) */
  target: RefObject<Object3D | null>
  /** samples kept = frames of history (default 42 ≈ 0.7 s at 60 fps) */
  length?: number
  /** head width in world units (default 0.14) */
  width?: number
  intensity?: number
  /** default Ectoplasm */
  color?: ColorRepresentation
  ref?: Ref<GhostTrailHandle>
}

const vertexShader = /* glsl */ `
attribute vec3 aNext;
attribute float aSide;
attribute float aT;
uniform float uWidth;
varying float vT;
varying float vSide;
void main() {
  vec4 a = viewMatrix * vec4(position, 1.0);
  vec4 b = viewMatrix * vec4(aNext, 1.0);
  vec2 t = b.xy - a.xy;
  float L = length(t);
  vec2 n = L > 1e-6 ? vec2(-t.y, t.x) / L : vec2(0.0, 1.0);
  float w = uWidth * pow(aT, 0.8);
  a.xy += n * aSide * w * 0.5;
  gl_Position = projectionMatrix * a;
  vT = aT;
  vSide = aSide;
}`

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uPresence;
varying float vT;
varying float vSide;
void main() {
  float across = 1.0 - abs(vSide);
  float a = pow(vT, 1.6) * smoothstep(0.0, 0.7, across) * uIntensity * uPresence;
  if (a < 0.003) discard;
  vec3 c = mix(uColor, vec3(1.0, 0.98, 0.94), pow(across, 4.0) * 0.55 * vT);
  gl_FragColor = vec4(c * a * 1.4, a);
  ${GLSL_OUTPUT}
}`

const P = new Vector3()

export function GhostTrail({ target, length = 42, width = 0.14, intensity, color = FX_COLORS.ecto, ref }: GhostTrailProps) {
  const calm = useReducedMotion()
  const cap = Math.max(4, Math.round(length))
  const uniforms = useMemo(
    () => ({
      uWidth: { value: 0.14 },
      uIntensity: { value: 1 },
      uPresence: { value: 0 },
      uColor: { value: new Color() },
    }),
    [],
  )
  const built = useMemo(() => {
    const buffer = new TrailBuffer(cap)
    const ordered = new Float32Array(cap * 3)
    const dirs = new Float32Array(cap * 3)
    const pos = new Float32Array(cap * 2 * 3)
    const next = new Float32Array(cap * 2 * 3)
    const side = new Float32Array(cap * 2)
    const t = new Float32Array(cap * 2)
    const idx: number[] = []
    for (let i = 0; i < cap; i++) {
      side[i * 2] = -1
      side[i * 2 + 1] = 1
      t[i * 2] = t[i * 2 + 1] = i / (cap - 1)
      if (i < cap - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const g = new BufferGeometry()
    const posAttr = new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage)
    const nextAttr = new BufferAttribute(next, 3).setUsage(DynamicDrawUsage)
    g.setAttribute('position', posAttr)
    g.setAttribute('aNext', nextAttr)
    g.setAttribute('aSide', new BufferAttribute(side, 1))
    g.setAttribute('aT', new BufferAttribute(t, 1))
    g.setIndex(idx)
    return { buffer, ordered, dirs, pos, next, posAttr, nextAttr, geometry: g, primed: false }
  }, [cap])
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
        side: DoubleSide,
      }),
    [uniforms],
  )
  useEffect(() => () => built.geometry.dispose(), [built])
  useEffect(() => () => material.dispose(), [material])

  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uWidth.value = width
    uniforms.uColor.value.set(color)
  }, [uniforms, width, color])
  useImperativeHandle(ref, () => uniformHandle({ intensity: uniforms.uIntensity }), [uniforms])

  const mesh = useRef<Mesh>(null)
  useLayoutEffect(() => {
    // world-space ribbon: skip the parent transform entirely
    const m = mesh.current
    if (!m) return
    m.matrixAutoUpdate = false
    m.matrixWorldAutoUpdate = false
    m.matrixWorld.identity()
  }, [])

  useFrame(() => {
    const obj = target.current
    const m = mesh.current
    if (!m) return
    m.visible = !calm && !!obj
    if (!obj || calm) {
      built.primed = false
      return
    }
    obj.getWorldPosition(P)
    if (!built.primed) {
      built.buffer.reset(P.x, P.y, P.z)
      built.primed = true
    } else built.buffer.push(P.x, P.y, P.z)
    const len = built.buffer.ordered(built.ordered)
    const o = built.ordered
    const d = built.dirs
    trailDirections(o, cap, d)
    for (let i = 0; i < cap; i++) {
      for (let s = 0; s < 2; s++) {
        const v = (i * 2 + s) * 3
        for (let c = 0; c < 3; c++) {
          built.pos[v + c] = o[i * 3 + c]
          // a point one unit along the trail: the shader only needs its screen-space direction
          built.next[v + c] = o[i * 3 + c] + d[i * 3 + c]
        }
      }
    }
    built.posAttr.needsUpdate = true
    built.nextAttr.needsUpdate = true
    uniforms.uPresence.value = Math.min(1, len / (width * 3))
  })

  return <mesh ref={mesh} geometry={built.geometry} material={material} frustumCulled={false} renderOrder={5} />
}
