/**
 * CutoutDissolve — a product cutout vaporises into ectoplasm (CLAUDE.md §4.4 "particle dissolution", FX-010,
 * docs/06 §10.4 step 6). A noise front (bottom-first, the salt burns upward) eats the cutout: pixels char,
 * flare along the burning edge, then vanish. Motes are born exactly where the front passes (only on opaque
 * pixels of the cutout, sampled in the vertex shader) and rise away. Everything is a pure function of
 * progress, so running progress back to 0 is the resurrection (motes fly back and re-form the creature).
 * Reduced motion: the cutout simply fades out, no motes, no edge.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, type Ref } from 'react'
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
  type Texture,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT } from '@/engine/shaders/glsl'
import { getNoiseTexture } from '@/engine/shaders/noiseTexture'
import { mulberry32 } from '@/engine/particles/rng'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'
import { useQualityTier } from './quality'

type V3 = [number, number, number]

export interface CutoutDissolveProps {
  /** the creature / product cutout (transparent background); sRGB colour space */
  map: Texture | null
  /** plane width in world units (default 1.6) */
  width?: number
  /** default: width × the image's aspect ratio */
  height?: number
  /** 0 intact → 1 fully dissolved (reverse = resurrection) */
  progress?: number
  intensity?: number
  seed?: number
  /** burning edge + motes (default Ectoplasm) */
  color?: ColorRepresentation
  /** motes before quality scaling (default 2400) */
  particles?: number
  position?: V3
  rotation?: V3
  ref?: Ref<FxHandle>
}

// dissolve order shared by the surface and the motes: noise + a bottom-first bias, in [~0.05, ~0.95]
const GLSL_FIELD = /* glsl */ `
uniform sampler2D uNoise;
uniform float uSeed;
float field(vec2 uv) {
  vec2 o = vec2(fract(uSeed * 0.1373), fract(uSeed * 0.2917));
  float n = texture2D(uNoise, uv * vec2(0.9, 1.1) + o).r * 0.65 + texture2D(uNoise, uv * 2.6 + o.yx).g * 0.35;
  return clamp(n * 0.62 + uv.y * 0.38, 0.0, 1.0);
}
// threshold: below min(field) at p = 0; passes max(field) at p ≈ 0.72 (surface gone), and by p = 1 it is past
// max(field) + the longest mote life (0.36), so every mote has died
float front(float p) { return mix(-0.04, 1.42, clamp(p, 0.0, 1.0)); }
`

const surfaceVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const surfaceFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uProgress;
uniform float uIntensity;
uniform float uCalm;
uniform vec3 uEdge;
varying vec2 vUv;
${GLSL_FIELD}
void main() {
  vec4 base = texture2D(uMap, vUv);
  if (base.a < 0.02) discard;
  if (uCalm > 0.5) {
    float a = base.a * (1.0 - clamp(uProgress, 0.0, 1.0));
    if (a < 0.01) discard;
    gl_FragColor = vec4(base.rgb, a);
  } else {
    float d = field(vUv) - front(uProgress);
    if (d < 0.0) discard;
    float edge = 1.0 - smoothstep(0.0, 0.045, d);
    float charred = 1.0 - smoothstep(0.0, 0.14, d);
    vec3 c = base.rgb * (1.0 - 0.65 * charred);
    c = mix(c, uEdge * (2.2 * uIntensity), edge * edge);
    gl_FragColor = vec4(c, base.a);
  }
  ${GLSL_OUTPUT}
}`

const moteVertex = /* glsl */ `
attribute vec4 aRand;
uniform sampler2D uMap;
uniform float uProgress;
uniform float uTime;
uniform float uSize;
uniform float uViewportH;
uniform vec2 uDim;
varying float vA;
${GLSL_FIELD}
void main() {
  vec2 uv = aRand.xy;
  float life = 0.22 + 0.14 * aRand.w;
  float age = (front(uProgress) - field(uv)) / life;
  float opaque = step(0.5, texture2D(uMap, uv).a);
  if (age <= 0.0 || age >= 1.0 || opaque < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vA = 0.0;
    return;
  }
  vec3 pos = vec3((uv - 0.5) * uDim, 0.0);
  float th = aRand.z * 6.2831853;
  float rise = age * (0.35 + 0.55 * aRand.z) * uDim.y * 0.5;
  pos += vec3(cos(th) * 0.18 * age, rise, sin(th) * 0.22 * age);
  pos.x += sin(uTime * 2.1 + aRand.w * 31.0) * 0.03 * age;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float sizeK = pow(1.0 - age, 0.7) * (0.6 + 0.8 * aRand.w);
  gl_PointSize = clamp(uSize * sizeK * projectionMatrix[1][1] * uViewportH * 0.5 / max(-mv.z, 0.01), 1.0, 40.0);
  vA = (1.0 - age) * smoothstep(0.0, 0.06, age);
}`

const moteFragment = /* glsl */ `
uniform vec3 uEdge;
uniform float uIntensity;
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.2, 1.0, r)) * vA * uIntensity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uEdge * a * 1.6, a);
  ${GLSL_OUTPUT}
}`

const imageAspect = (map: Texture | null) => {
  const img = map?.image as { width?: number; height?: number } | undefined
  return img?.width && img.height ? img.height / img.width : 1
}

export function CutoutDissolve({
  map,
  width = 1.6,
  height,
  progress,
  intensity,
  seed = 5,
  color = FX_COLORS.ecto,
  particles = 2400,
  position,
  rotation,
  ref,
}: CutoutDissolveProps) {
  const calm = useReducedMotion()
  const { particleScale } = useQualityTier()
  const h = height ?? width * imageAspect(map)
  const n = Math.max(64, Math.round(particles * particleScale))

  const uniforms = useMemo(
    () => ({
      uMap: { value: null as Texture | null },
      uNoise: { value: getNoiseTexture() },
      uSeed: { value: 5 },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uCalm: { value: 0 },
      uTime: { value: 0 },
      uSize: { value: 0.026 },
      uViewportH: { value: 800 },
      uDim: { value: [1, 1] as [number, number] },
      uEdge: { value: new Color() },
    }),
    [],
  )
  const plane = useMemo(() => new PlaneGeometry(1, 1), [])
  const surface = useMemo(
    () => new ShaderMaterial({ uniforms, vertexShader: surfaceVertex, fragmentShader: surfaceFragment, transparent: true, depthWrite: false, side: DoubleSide }),
    [uniforms],
  )
  const motes = useMemo(() => {
    const g = new BufferGeometry()
    const rng = mulberry32(seed + 101)
    g.setAttribute('aRand', new BufferAttribute(Float32Array.from({ length: n * 4 }, rng), 4))
    // positions are computed in the shader; three still needs a position attribute to count vertices
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    return g
  }, [n, seed])
  const moteMaterial = useMemo(
    () =>
      new ShaderMaterial({
        uniforms,
        vertexShader: moteVertex,
        fragmentShader: moteFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
      }),
    [uniforms],
  )
  useEffect(() => () => motes.dispose(), [motes])
  useEffect(
    () => () => {
      plane.dispose()
      surface.dispose()
      moteMaterial.dispose()
    },
    [plane, surface, moteMaterial],
  )

  useUniformProp(uniforms.uProgress, progress)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uMap.value = map
    uniforms.uSeed.value = seed
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uDim.value = [width, h]
    uniforms.uEdge.value.set(color)
  }, [uniforms, map, seed, calm, width, h, color])
  useImperativeHandle(ref, () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity }), [uniforms])

  useFrame(({ clock, size, viewport }) => {
    uniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
    uniforms.uViewportH.value = size.height * viewport.dpr
  })

  if (!map) return null
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={plane} material={surface} scale={[width, h, 1]} renderOrder={3} />
      <points geometry={motes} material={moteMaterial} visible={!calm} frustumCulled={false} renderOrder={4} />
    </group>
  )
}
