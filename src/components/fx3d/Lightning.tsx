/**
 * Lightning — procedural branching bolt between two points (CLAUDE.md §3.3 "lightning strikes", FX-004).
 * Channel shapes come from the deterministic generateBolt (midpoint displacement + branches). One shape per
 * stroke is pre-built into a single camera-facing ribbon mesh at mount; per frame only uniforms change
 * (which shape, leader front, brightness) — no allocation, no geometry rebuild.
 *  - mode 'strike': progress 0→1 = stepped leader grows → return stroke → ≤2 restrikes → fade.
 *    Impact glow + point light at `to` light the scene (local, never a full-screen flash).
 *  - mode 'arc': continuous crackle (electrodes charging); progress = strength. Shape re-forms at 3 Hz,
 *    brightness flicker ≤ 8 % — under the WCAG 2.3.1 flash thresholds.
 * Reduced motion: no flicker or restrikes; the bolt fades in and out once.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  PlaneGeometry,
  ShaderMaterial,
  type ColorRepresentation,
  type PointLight,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT } from '@/engine/shaders/glsl'
import { generateBolt, MAX_RESTRIKES, newStrikeState, strikeEnvelope } from '@/engine/particles/bolt'
import { uniformHandle, useUniformProp, type FxHandle } from './handle'

type V3 = [number, number, number]

export interface LightningProps {
  from: V3
  to: V3
  seed?: number
  mode?: 'strike' | 'arc'
  /** strike: the whole strike 0..1 · arc: strength 0..1 */
  progress?: number
  intensity?: number
  /** strike only, 0..2 (capped: ≤ 3 flashes per strike) */
  restrikes?: number
  /** channel width in world units (default 0.05) */
  width?: number
  /** glow colour (default Candy Corn — the lightning token) */
  color?: ColorRepresentation
  /** white-hot core (default Bone) */
  coreColor?: ColorRepresentation
  /** midpoint passes (default 6) */
  generations?: number
  branchChance?: number
  /** impact glow + point light at `to` (default true) */
  impact?: boolean
  /** peak point-light intensity (default 40) */
  lightIntensity?: number
  ref?: Ref<FxHandle>
}

const vertexShader = /* glsl */ `
attribute vec3 aOther;
attribute float aSide;
attribute float aEnd;
attribute float aT;
attribute float aW;
attribute float aBranch;
attribute float aVariant;
uniform float uVariant;
uniform float uWidth;
varying float vSide;
varying float vT;
varying float vBranch;
void main() {
  vSide = aSide;
  vT = aT;
  vBranch = aBranch;
  if (abs(aVariant - uVariant) > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 mvThis = modelViewMatrix * vec4(position, 1.0);
  vec4 mvOther = modelViewMatrix * vec4(aOther, 1.0);
  float endSign = aEnd > 0.5 ? 1.0 : -1.0;
  vec3 dir = normalize(mvOther.xyz - mvThis.xyz) * -endSign;
  vec3 side = normalize(cross(dir, normalize(-mvThis.xyz)) + vec3(1e-6));
  float w = uWidth * aW;
  vec3 p = mvThis.xyz + side * aSide * w + dir * endSign * w * 0.35;
  gl_Position = projectionMatrix * vec4(p, 1.0);
}`

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uBrightness;
uniform float uLeader;
uniform float uBranches;
uniform float uIntensity;
varying float vSide;
varying float vT;
varying float vBranch;
void main() {
  if (vT > uLeader) discard;
  float s = abs(vSide);
  float core = exp(-s * s * 24.0);
  float glow = exp(-s * s * 3.2);
  float head = uLeader < 100.0 ? exp(-(uLeader - vT) * 45.0) : 0.0;
  float b = uBrightness * mix(1.0, uBranches, vBranch) + head * 0.9;
  vec3 col = uCore * core * 3.2 + uColor * glow * 1.5;
  gl_FragColor = vec4(col * b * uIntensity, 1.0);
  ${GLSL_OUTPUT}
}`

const impactVertex = /* glsl */ `
uniform float uScale;
varying vec2 vUv;
void main() {
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uScale;
  gl_Position = projectionMatrix * mv;
  vUv = uv;
}`

const impactFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uFlash;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float glow = exp(-r * r * 9.0);
  float core = exp(-r * r * 60.0);
  vec3 col = uColor * glow * 1.3 + uCore * core * 2.5;
  gl_FragColor = vec4(col * uFlash * uIntensity, 1.0);
  ${GLSL_OUTPUT}
}`

function buildChannels(from: V3, to: V3, seed: number, variants: number, generations: number, branchChance: number) {
  const pos: number[] = []
  const other: number[] = []
  const side: number[] = []
  const end: number[] = []
  const t: number[] = []
  const w: number[] = []
  const branch: number[] = []
  const variant: number[] = []
  const index: number[] = []
  for (let v = 0; v < variants; v++) {
    const bolt = generateBolt(from, to, { seed: seed + v * 7919, generations, branchChance })
    for (const path of bolt.paths) {
      const pts = path.points
      const depthW = path.depth === 0 ? 1 : path.depth === 1 ? 0.5 : 0.3
      for (let i = 0; i < pts.length - 1; i++) {
        const base = pos.length / 3
        const taper = path.depth === 0 ? 1 : 1 - 0.6 * (i / (pts.length - 1))
        for (const [e, s] of [
          [0, -1],
          [0, 1],
          [1, -1],
          [1, 1],
        ]) {
          const me = pts[i + e]
          const ot = pts[i + 1 - e]
          pos.push(me[0], me[1], me[2])
          other.push(ot[0], ot[1], ot[2])
          side.push(s)
          end.push(e)
          t.push(path.t[i + e])
          w.push(depthW * taper)
          branch.push(path.depth > 0 ? 1 : 0)
          variant.push(v)
        }
        index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('aOther', new BufferAttribute(new Float32Array(other), 3))
  g.setAttribute('aSide', new BufferAttribute(new Float32Array(side), 1))
  g.setAttribute('aEnd', new BufferAttribute(new Float32Array(end), 1))
  g.setAttribute('aT', new BufferAttribute(new Float32Array(t), 1))
  g.setAttribute('aW', new BufferAttribute(new Float32Array(w), 1))
  g.setAttribute('aBranch', new BufferAttribute(new Float32Array(branch), 1))
  g.setAttribute('aVariant', new BufferAttribute(new Float32Array(variant), 1))
  g.setIndex(index)
  return g
}

const FULL = 1e6

export function Lightning({
  from,
  to,
  seed = 11,
  mode = 'strike',
  progress,
  intensity,
  restrikes = MAX_RESTRIKES,
  width = 0.05,
  color = FX_COLORS.candy,
  coreColor = FX_COLORS.bone,
  generations = 6,
  branchChance = 0.16,
  impact = true,
  lightIntensity = 40,
  ref,
}: LightningProps) {
  const calm = useReducedMotion()
  const [fx, fy, fz] = from
  const [tx, ty, tz] = to
  const strikes = Math.min(MAX_RESTRIKES, Math.max(0, Math.round(restrikes)))
  const variants = mode === 'arc' ? 3 : strikes + 1

  const uniforms = useMemo(
    () => ({
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uVariant: { value: 0 },
      uWidth: { value: 0.05 },
      uBrightness: { value: 0 },
      uLeader: { value: 0 },
      uBranches: { value: 1 },
      uColor: { value: new Color() },
      uCore: { value: new Color() },
    }),
    [],
  )
  const impactUniforms = useMemo(
    () => ({
      uScale: { value: 1 },
      uFlash: { value: 0 },
      uIntensity: uniforms.uIntensity,
      uColor: uniforms.uColor,
      uCore: uniforms.uCore,
    }),
    [uniforms],
  )
  const geometry = useMemo(
    () => buildChannels([fx, fy, fz], [tx, ty, tz], seed, variants, generations, branchChance),
    [fx, fy, fz, tx, ty, tz, seed, variants, generations, branchChance],
  )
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
  const impactGeometry = useMemo(() => new PlaneGeometry(1, 1), [])
  const impactMaterial = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: impactUniforms,
        vertexShader: impactVertex,
        fragmentShader: impactFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
      }),
    [impactUniforms],
  )
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(
    () => () => {
      material.dispose()
      impactGeometry.dispose()
      impactMaterial.dispose()
    },
    [material, impactGeometry, impactMaterial],
  )

  useUniformProp(uniforms.uProgress, progress)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uWidth.value = width
    uniforms.uColor.value.set(color)
    uniforms.uCore.value.set(coreColor)
  }, [uniforms, width, color, coreColor])
  useImperativeHandle(ref, () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity }), [uniforms])

  const light = useRef<PointLight>(null)
  const state = useMemo(newStrikeState, [])
  const span = Math.hypot(tx - fx, ty - fy, tz - fz)

  useFrame(({ clock }) => {
    const p = uniforms.uProgress.value
    const s = state
    if (mode === 'arc') {
      const time = clock.elapsedTime
      s.leader = FULL
      s.variant = calm ? 0 : Math.floor(time * 3) % variants
      s.brightness = Math.min(1, Math.max(0, p)) * (calm ? 0.85 : 0.84 + 0.08 * Math.sin(time * 31) * Math.sin(time * 17.3))
      s.branches = 0.55
      s.flash = s.brightness * 0.25
    } else if (calm) {
      const k = Math.sin(Math.PI * Math.min(1, Math.max(0, p)))
      s.leader = FULL
      s.variant = 0
      s.brightness = 0.7 * k
      s.branches = 0.5
      s.flash = 0.25 * k
    } else {
      strikeEnvelope(p, strikes, s)
    }
    uniforms.uLeader.value = s.leader
    uniforms.uVariant.value = s.variant
    uniforms.uBrightness.value = s.brightness
    uniforms.uBranches.value = s.branches
    impactUniforms.uFlash.value = s.flash
    impactUniforms.uScale.value = span * (0.35 + 0.25 * s.flash)
    if (light.current) light.current.intensity = s.flash * lightIntensity * uniforms.uIntensity.value
  })

  return (
    <group>
      <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
      {impact && (
        <>
          <mesh geometry={impactGeometry} material={impactMaterial} position={to} frustumCulled={false} renderOrder={4} />
          <pointLight ref={light} position={to} color={color} intensity={0} distance={span * 3} decay={2} />
        </>
      )}
    </group>
  )
}
