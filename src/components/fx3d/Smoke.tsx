/**
 * Smoke — purple ritual smoke (CLAUDE.md §3.1 "purple smoke", docs/04 §11.1 step 6).
 * Instanced camera-facing billboards, shaded with the shared tileable noise texture (domain-warped, two
 * fetches per pixel — cheap enough for mid-range GPUs). All motion is computed in the vertex shader from
 * per-puff seeds: zero CPU work per frame besides two uniforms.
 *  - variant 'ambient': continuous rising smoke from a disk; `progress` = density (0 none → 1 full).
 *  - variant 'puff': lift-off burst; `progress` 0→1 plays the whole puff (expand, rise, dissolve).
 * Reduced motion: smoke stops moving; the puff becomes a short fade (docs/10 §12.2 "smoke → short fade").
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  PlaneGeometry,
  ShaderMaterial,
  type ColorRepresentation,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT } from '@/engine/shaders/glsl'
import { getNoiseTexture } from '@/engine/shaders/noiseTexture'
import { mulberry32 } from '@/engine/particles/rng'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'
import { useQualityTier } from './quality'

type V3 = [number, number, number]

export interface SmokeProps {
  variant?: 'ambient' | 'puff'
  /** billboards before quality scaling (default 26 ambient / 20 puff) */
  count?: number
  /** emitter radius (default 1.5) */
  radius?: number
  /** rise height (default 2.2) */
  height?: number
  /** billboard size in world units (default 1.3) */
  size?: number
  /** ambient: density 0..1 · puff: the whole burst 0..1 */
  progress?: number
  intensity?: number
  seed?: number
  /** body colour (default Ghost Violet) */
  color?: ColorRepresentation
  /** light from below (ritual circle) tint (default Ghost Violet) */
  glowColor?: ColorRepresentation
  /** ambient drift speed multiplier (default 1) */
  speed?: number
  position?: V3
  ref?: Ref<FxHandle>
}

const vertexShader = /* glsl */ `
attribute vec4 aRand;
uniform float uTime;
uniform float uProgress;
uniform float uRadius;
uniform float uHeight;
uniform float uSize;
uniform float uSpeed;
uniform float uCalm;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying float vH;
#define TAU 6.28318530718
void main() {
  vec3 center;
  float scale;
  float alpha;
  float rotA;
#ifdef PUFF
  float p = clamp(uProgress, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - p, 3.0);
  float th = TAU * aRand.z;
  float dist = uRadius * (0.2 + 0.8 * aRand.y) * mix(e, 0.35, uCalm);
  center = vec3(cos(th) * dist, uHeight * 0.4 * mix(e, 0.4, uCalm) * (0.25 + aRand.w) + 0.08, sin(th) * dist);
  scale = uSize * (0.45 + 0.9 * aRand.x) * mix(0.45 + 1.1 * e, 1.0, uCalm);
  alpha = pow(sin(3.14159265 * p), 0.7) * (0.55 + 0.45 * aRand.w);
  rotA = aRand.w * TAU + p * (aRand.x - 0.5) * 2.0 * (1.0 - uCalm);
#else
  float life = fract(uTime * uSpeed * (0.045 + 0.035 * aRand.x) + aRand.y);
  float th = TAU * aRand.z + life * (aRand.w - 0.5) * 1.4;
  float rr = uRadius * sqrt(aRand.w) * (0.55 + 0.65 * life);
  center = vec3(cos(th) * rr, uHeight * life, sin(th) * rr);
  center.x += sin(life * 5.0 + aRand.y * TAU) * 0.12 * uSize;
  scale = uSize * (0.55 + 0.85 * life) * (0.7 + 0.6 * aRand.x);
  alpha = smoothstep(0.0, 0.2, life) * (1.0 - smoothstep(0.45, 1.0, life)) * clamp(uProgress, 0.0, 1.0);
  rotA = aRand.x * TAU + uTime * 0.07 * (aRand.y - 0.5);
#endif
  vec4 world = modelMatrix * vec4(center, 1.0);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(rotA), s = sin(rotA);
  vec2 q = mat2(c, s, -s, c) * position.xy;
  world.xyz += (right * q.x + up * q.y) * scale;
  gl_Position = projectionMatrix * viewMatrix * world;
  vUv = uv;
  vAlpha = alpha;
  vSeed = aRand.x * 13.17 + aRand.y * 7.31;
  vH = clamp(center.y / max(uHeight, 0.001), 0.0, 1.0);
}`

const fragmentShader = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uColor;
uniform vec3 uGlow;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying float vH;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  vec2 q = vUv * 0.8 + vec2(vSeed, vSeed * 0.37);
  float n1 = texture2D(uNoise, q + vec2(0.0, -uTime * 0.022)).r;
  float n2 = texture2D(uNoise, q * 2.2 + (n1 - 0.5) * 0.4 + vec2(uTime * 0.013, 0.0)).g;
  float dens = n1 * 0.62 + n2 * 0.38;
  float mask = 1.0 - smoothstep(0.2, 0.95, r + (0.5 - dens) * 0.6);
  float a = mask * smoothstep(0.18, 0.72, dens) * vAlpha * uIntensity * 0.5;
  if (a < 0.003) discard;
  vec3 body = mix(uColor * 0.28, uColor * 0.95, smoothstep(0.3, 0.85, dens));
  body += uGlow * (1.0 - vH) * 0.45 * dens;
  gl_FragColor = vec4(body, min(a, 1.0));
  ${GLSL_OUTPUT}
}`

export function Smoke({
  variant = 'ambient',
  count,
  radius = 1.5,
  height = 2.2,
  size = 1.3,
  progress,
  intensity,
  seed = 3,
  color = FX_COLORS.violet,
  glowColor = FX_COLORS.violet,
  speed = 1,
  position,
  ref,
}: SmokeProps) {
  const calm = useReducedMotion()
  const { smokeScale } = useQualityTier()
  const n = Math.max(3, Math.round((count ?? (variant === 'puff' ? 20 : 26)) * smokeScale))

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uRadius: { value: 1 },
      uHeight: { value: 1 },
      uSize: { value: 1 },
      uSpeed: { value: 1 },
      uCalm: { value: 0 },
      uColor: { value: new Color() },
      uGlow: { value: new Color() },
      uNoise: { value: getNoiseTexture() },
    }),
    [],
  )
  const geometry = useMemo(() => {
    const base = new PlaneGeometry(1, 1)
    const g = new InstancedBufferGeometry()
    g.index = base.index
    g.setAttribute('position', base.getAttribute('position'))
    g.setAttribute('uv', base.getAttribute('uv'))
    const rng = mulberry32(seed)
    g.setAttribute('aRand', new InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, rng), 4))
    g.instanceCount = n
    return g
  }, [n, seed])
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        defines: variant === 'puff' ? { PUFF: '' } : {},
        transparent: true,
        depthWrite: false,
      }),
    [uniforms, variant],
  )
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])

  useUniformProp(uniforms.uProgress, progress)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uRadius.value = radius
    uniforms.uHeight.value = height
    uniforms.uSize.value = size
    uniforms.uSpeed.value = speed
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uColor.value.set(color)
    uniforms.uGlow.value.set(glowColor)
  }, [uniforms, radius, height, size, speed, calm, color, glowColor])
  useImperativeHandle(ref, () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity }), [uniforms])

  useFrame(({ clock }) => {
    uniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
  })

  return <mesh geometry={geometry} material={material} position={position} frustumCulled={false} renderOrder={2} />
}
