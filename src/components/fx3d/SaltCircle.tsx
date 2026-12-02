/**
 * SaltCircle — the exorcism circle (CLAUDE.md §4.4/§4.8 "salt circle animation", FX-009, docs/06 §10.4 step 2).
 * One SDF quad. A grainy, hand-poured salt line runs clockwise from 12 o'clock with a bright pour head, an inner
 * line follows counter-clockwise, four salt crosses mark the cardinal points as the pour passes them; then the
 * seal flares in Blood Pop (HDR, blooms) and stays lit while the creature dissolves.
 * progress: 0 nothing → 0.85 salt fully poured → 1 sealed. Reduced motion: the whole circle fades in, no pour
 * head, no flare. Salt is Bone (Blood Pop = destructive action, CLAUDE.md §5.3).
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, Color, DoubleSide, PlaneGeometry, ShaderMaterial, type ColorRepresentation } from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_HASH, GLSL_OUTPUT, GLSL_SDF } from '@/engine/shaders/glsl'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'
import { SALT_CROSS, SALT_INNER, SALT_OUTER, SALT_POURED } from './saltPour'

type V3 = [number, number, number]

export interface SaltCircleProps {
  /** outer radius in world units (default 1.6) */
  radius?: number
  /** 0 → 0.85 salt poured → 1 sealed */
  progress?: number
  intensity?: number
  seed?: number
  /** salt colour (default Bone) */
  color?: ColorRepresentation
  /** seal flare colour (default Blood Pop) */
  sealColor?: ColorRepresentation
  /** face +Z instead of lying on the floor */
  upright?: boolean
  position?: V3
  rotation?: V3
  ref?: Ref<FxHandle>
}

/** the salt-poured phase ends here; the rest of progress is the seal (shared with the 2D ring: ./saltPour) */
export { SALT_POURED }

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uIntensity;
uniform float uSeed;
uniform float uCalm;
uniform vec3 uSalt;
uniform vec3 uSeal;
varying vec2 vUv;
#define TAU 6.28318530718
#define PI 3.14159265359
${GLSL_HASH}
${GLSL_SDF}

float ang01(vec2 p) { return fract(0.25 - atan(p.y, p.x) / TAU); }
// periodic value noise around the circle (n cells per turn, no seam at 12 o'clock)
float pnoise(float a, float n) {
  float x = fract(a) * n;
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash11(mod(i, n) + uSeed * 13.0), hash11(mod(i + 1.0, n) + uSeed * 13.0), f);
}
// round salt grains: one jittered dot per cell, varied size and brightness
float grains(vec2 p, float salt) {
  vec2 q = p / 0.0062;
  vec2 cell = floor(q);
  float h = hash21(cell + uSeed * 7.0 + salt);
  vec2 c = vec2(hash21(cell + 1.3), hash21(cell + 7.9)) * 0.5 + 0.25;
  float d = (length(fract(q) - c) - (0.26 + 0.22 * h)) * 0.0062;
  return fillAA(d) * step(0.18, h) * (0.55 + 0.45 * hash21(cell * 1.7 + 3.1));
}
// uneven poured line: width + wobble vary along the circle; grainy body plus loose scattered grains
float saltLine(vec2 p, float r, float a, float R, float w0, float salt) {
  float w = w0 * (0.65 + 0.7 * pnoise(a + salt, 41.0));
  float wob = (pnoise(a + 0.37 + salt, 17.0) - 0.5) * w0 * 1.1;
  float d = abs(r - R - wob) - w;
  float g = grains(p, salt);
  float body = fillAA(d) * (0.3 + 0.7 * g);
  float loose = g * step(0.9, hash21(floor(p / 0.0062) + 17.0 + salt)) * exp(-max(d, 0.0) * 55.0);
  return body + loose * 0.8;
}
// clockwise sweep with a soft front; reduced motion = everything drawn (faded by alpha below)
float drawn(float a, float k) { return mix(1.0 - smoothstep(k - 0.004, k, a), 1.0, uCalm) * step(0.0001, k); }

void main() {
  vec2 p = (vUv * 2.0 - 1.0) * 1.12;
  float r = length(p);
  if (r > 1.1) discard;
  float a = ang01(p);
  float pour = clamp(uProgress / ${SALT_POURED.toFixed(2)}, 0.0, 1.0);
  float seal = smoothstep(${SALT_POURED.toFixed(2)}, 1.0, uProgress);
  float k1 = clamp(pour * 1.25, 0.0, 1.0);
  float k2 = clamp(pour * 1.25 - 0.25, 0.0, 1.0);

  float salt = saltLine(p, r, a, ${SALT_OUTER.toFixed(2)}, 0.03, 0.0) * drawn(a, k1);
  salt += saltLine(p, r, a, ${SALT_INNER.toFixed(2)}, 0.011, 5.3) * drawn(1.0 - a, k2) * 0.8;

  // four salt crosses just outside the ring, laid as the pour passes them
  for (int i = 0; i < 4; i++) {
    float th = float(i) * 0.25;
    vec2 c = ${SALT_CROSS.toFixed(2)} * vec2(sin(th * TAU), cos(th * TAU));
    vec2 q = p - c;
    float d = min(sdSeg(q, vec2(-0.045, 0.0), vec2(0.045, 0.0)), sdSeg(q, vec2(0.0, -0.045), vec2(0.0, 0.045))) - 0.009;
    float on = mix(step(th + 0.02, k1), 1.0, uCalm) * step(0.0001, k1);
    salt += fillAA(d) * (0.4 + 0.6 * grains(p, 9.1)) * on;
  }

  // pour head: a brighter heap with falling glitter at the front of the outer line
  float head = (1.0 - uCalm) * step(0.0001, k1) * step(k1, 0.999);
  head *= exp(-abs(a - k1) * TAU * 0.9 / 0.05) * exp(-abs(r - ${SALT_OUTER.toFixed(2)}) / 0.05);
  head *= 0.75 + 0.5 * hash21(floor(p / 0.0062) + floor(uTime * 24.0));

  float flare = sin(PI * seal) * (1.0 - uCalm);
  vec3 col = mix(uSalt, uSeal, seal * 0.85);
  float lit = salt * (0.55 + seal * 2.2 + flare * 1.6) + head * 0.9;
  float halo = exp(-abs(r - ${SALT_OUTER.toFixed(2)}) * 13.0) * (0.22 * seal + 0.9 * flare) + (1.0 - smoothstep(0.0, 0.88, r)) * seal * 0.05;
  vec3 outc = col * lit + uSeal * halo;
  float fade = mix(1.0, pour, uCalm);
  gl_FragColor = vec4(outc * uIntensity * fade, 1.0);
  ${GLSL_OUTPUT}
}`

export function SaltCircle({
  radius = 1.6,
  progress,
  intensity,
  seed = 4,
  color = FX_COLORS.bone,
  sealColor = FX_COLORS.blood,
  upright = false,
  position,
  rotation,
  ref,
}: SaltCircleProps) {
  const calm = useReducedMotion()
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uSeed: { value: 4 },
      uCalm: { value: 0 },
      uSalt: { value: new Color() },
      uSeal: { value: new Color() },
    }),
    [],
  )
  const geometry = useMemo(() => new PlaneGeometry(2.24, 2.24), [])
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
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useUniformProp(uniforms.uProgress, progress)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uSeed.value = seed
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uSalt.value.set(color)
    uniforms.uSeal.value.set(sealColor)
  }, [uniforms, seed, calm, color, sealColor])
  useImperativeHandle(ref, () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity }), [uniforms])

  useFrame(({ clock }) => {
    uniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
  })

  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geometry} material={material} scale={radius} rotation-x={upright ? 0 : -Math.PI / 2} renderOrder={1} />
    </group>
  )
}
