/**
 * EctoParticles — GPU ectoplasm motes (CLAUDE.md §3.1 "scanning particles", docs/04 §11.1 "ectoplasm rises").
 * One Points draw call; every particle is a pure function of (seed, time, progress) evaluated in the vertex
 * shader (curl-noise swirl), so there is no CPU simulation and no per-frame allocation.
 * Modes:
 *  - 'drift'   ambient motes looping upward through a box/disk; progress = how many are present (0..1)
 *  - 'attract' progress pulls every mote into an orbit around `attractor` ("the soul enters")
 *  - 'burst'   progress 0→1 explodes motes out of `attractor`, they rise, shrink and die
 *  - 'scan'    dim dust that lights up as the scan beam (handle.scan, local y) passes; progress = opacity
 * Reduced motion: drift slows to near-still, bursts become a static fade (docs/10 §12.2).
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  ShaderMaterial,
  Vector3,
  type ColorRepresentation,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_HASH, GLSL_NOISE, GLSL_OUTPUT } from '@/engine/shaders/glsl'
import { mulberry32 } from '@/engine/particles/rng'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'
import { useQualityTier } from './quality'

type V3 = [number, number, number]
export type ParticleMode = 'drift' | 'attract' | 'burst' | 'scan'

export interface EctoHandle extends FxHandle {
  /** scan mode: beam height in the particles' local space */
  scan: number
}

export interface EctoParticlesProps {
  mode?: ParticleMode
  /** particles before quality scaling (default 700) */
  count?: number
  /** half-extents of the emitter box (drift/attract/scan); burst uses x as its radius (default [1.6, 1.2, 1.6]) */
  area?: V3
  /** drift spawn shape: fill the box, or rise from a floor disk of radius area[0] */
  emitter?: 'volume' | 'floor'
  /** world size of one mote (default 0.05) */
  size?: number
  speed?: number
  /** attract target / burst origin, local space (default [0, 0, 0]) */
  attractor?: V3
  progress?: number
  intensity?: number
  seed?: number
  /** default Ectoplasm */
  color?: ColorRepresentation
  position?: V3
  ref?: Ref<EctoHandle>
}

const vertexShader = /* glsl */ `
attribute vec4 aRand;
uniform float uTime;
uniform float uProgress;
uniform float uSize;
uniform float uSpeed;
uniform float uCalm;
uniform float uViewportH;
uniform float uScan;
uniform vec3 uArea;
uniform vec3 uAttractor;
varying float vAlpha;
varying float vHot;
#define TAU 6.28318530718
${GLSL_HASH}
${GLSL_NOISE}
void main() {
  vec3 pos;
  float alpha;
  float hot = 0.0;
  float sizeK = 0.55 + 0.9 * aRand.x;
  float t = uTime * uSpeed;
#if defined(MODE_BURST)
  float p = clamp(uProgress, 0.0, 1.0);
  vec3 dir = normalize(aRand.xyz * 2.0 - 1.0 + vec3(0.0, 0.55, 0.0));
  float e = 1.0 - pow(1.0 - p, 3.0);
  pos = uAttractor + dir * uArea.x * (0.3 + 0.7 * aRand.w) * mix(e, 0.45, uCalm);
  pos.y += p * p * 0.6 * uArea.y * (1.0 - uCalm);
  pos += curl3(pos * 1.4 + aRand.w * 9.0) * 0.1 * p * (1.0 - uCalm);
  alpha = mix((1.0 - p * p) * smoothstep(0.0, 0.03, p), sin(3.14159265 * p) * 0.6, uCalm);
  hot = 1.0 - p;
  sizeK *= mix(1.0 - 0.55 * p, 1.0, uCalm);
#else
  float h = uArea.y * 2.0;
  float y = mod(position.y + uArea.y + t * (0.07 + 0.11 * aRand.y), h) - uArea.y;
  pos = vec3(position.x, y, position.z);
  pos += curl3(pos * 0.75 + vec3(0.0, t * 0.05, 0.0) + aRand.z * 4.0) * 0.16;
  float life = (y + uArea.y) / h;
  alpha = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.68, 1.0, life));
  #if defined(MODE_ATTRACT)
    float k = clamp(uProgress * 1.5 - aRand.w * 0.5, 0.0, 1.0);
    k = k * k * (3.0 - 2.0 * k);
    float orbitA = t * (1.4 + aRand.x) + aRand.y * TAU;
    vec3 orbit = vec3(cos(orbitA), (aRand.z - 0.5) * 0.7, sin(orbitA)) * (0.1 + 0.28 * aRand.w) * (1.0 - 0.45 * k);
    pos = mix(pos, uAttractor + orbit, k);
    alpha = mix(alpha, 1.0, k);
    hot = k;
  #elif defined(MODE_SCAN)
    float lit = exp(-abs(pos.y - uScan) * 10.0);
    alpha *= mix(0.07, 1.0, lit) * clamp(uProgress, 0.0, 1.0);
    pos.z += lit * 0.05;
    hot = lit;
  #else
    alpha *= step(aRand.w, uProgress);
  #endif
#endif
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * sizeK * projectionMatrix[1][1] * uViewportH * 0.5 / max(-mv.z, 0.01), 1.0, 48.0);
  vAlpha = alpha;
  vHot = hot;
}`

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying float vAlpha;
varying float vHot;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c) * 4.0;
  float core = exp(-d2 * 10.0);
  float halo = exp(-d2 * 2.6) * 0.3;
  float a = (core + halo) * vAlpha;
  if (a < 0.004) discard;
  vec3 col = uColor * (core * (1.0 + vHot * 1.8) + halo) + vec3(core * core * 0.5 * vHot);
  gl_FragColor = vec4(col * vAlpha * uIntensity, 1.0);
  ${GLSL_OUTPUT}
}`

export function EctoParticles({
  mode = 'drift',
  count = 700,
  area = [1.6, 1.2, 1.6],
  emitter = 'volume',
  size = 0.05,
  speed = 1,
  attractor = [0, 0, 0],
  progress,
  intensity,
  seed = 5,
  color = FX_COLORS.ecto,
  position,
  ref,
}: EctoParticlesProps) {
  const calm = useReducedMotion()
  const { particleScale } = useQualityTier()
  const n = Math.max(16, Math.round(count * particleScale))
  const [ax, ay, az] = area
  const [tx, ty, tz] = attractor

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uSize: { value: 0.05 },
      uSpeed: { value: 1 },
      uCalm: { value: 0 },
      uViewportH: { value: 800 },
      uScan: { value: 0 },
      uArea: { value: new Vector3() },
      uAttractor: { value: new Vector3() },
      uColor: { value: new Color() },
    }),
    [],
  )
  const geometry = useMemo(() => {
    const rng = mulberry32(seed)
    const pos = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      if (emitter === 'floor') {
        const r = ax * Math.sqrt(rng())
        const th = rng() * Math.PI * 2
        pos.set([Math.cos(th) * r, (rng() * 2 - 1) * ay, Math.sin(th) * r], i * 3)
      } else {
        pos.set([(rng() * 2 - 1) * ax, (rng() * 2 - 1) * ay, (rng() * 2 - 1) * az], i * 3)
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('aRand', new BufferAttribute(Float32Array.from({ length: n * 4 }, rng), 4))
    return g
  }, [n, seed, emitter, ax, ay, az])
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        defines: { [`MODE_${mode.toUpperCase()}`]: '' },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
      }),
    [uniforms, mode],
  )
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])

  useUniformProp(uniforms.uProgress, progress)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uSize.value = size
    uniforms.uSpeed.value = speed
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uArea.value.set(ax, ay, az)
    uniforms.uAttractor.value.set(tx, ty, tz)
    uniforms.uColor.value.set(color)
  }, [uniforms, size, speed, calm, ax, ay, az, tx, ty, tz, color])
  useImperativeHandle(
    ref,
    () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity, scan: uniforms.uScan }),
    [uniforms],
  )

  useFrame(({ clock, size: s, viewport }) => {
    uniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
    uniforms.uViewportH.value = s.height * viewport.dpr
  })

  return <points geometry={geometry} material={material} position={position} frustumCulled={false} renderOrder={3} />
}
