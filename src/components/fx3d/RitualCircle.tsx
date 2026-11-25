/**
 * RitualCircle — SDF sigil for the Summon ritual (CLAUDE.md §3.1 "animated ritual circle").
 * A laboratory dial crossed with an occult seal: double ring, measurement ticks, a band of procedural
 * runes (seeded), a rotating dashed ring, a {7/3} heptagram and a core. Dormant it is a faint floor
 * engraving; `progress` draws each layer on like a pen (ecto pen-tip), runes ignite one by one, and the
 * last 20 % ignites the whole seal from the centre outward (violet → ectoplasm, HDR for bloom).
 * Reduced motion: no rotation/flicker, layers fade in instead of sweeping.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, Color, DoubleSide, PlaneGeometry, ShaderMaterial, type ColorRepresentation } from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_HASH, GLSL_OUTPUT, GLSL_SDF } from '@/engine/shaders/glsl'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'

type V3 = [number, number, number]

export interface RitualCircleProps {
  /** outer radius in world units (default 2) */
  radius?: number
  /** 0 dormant engraving → 0.8 fully drawn → 1 ignited */
  progress?: number
  intensity?: number
  /** rune set */
  seed?: number
  /** line colour (default Ghost Violet) */
  color?: ColorRepresentation
  /** ignition + pen-tip colour (default Ectoplasm) */
  hotColor?: ColorRepresentation
  /** runes around the band (default 18) */
  runes?: number
  /** rotation speed multiplier (default 1) */
  spin?: number
  /** face +Z instead of lying on the floor */
  upright?: boolean
  position?: V3
  rotation?: V3
  ref?: Ref<FxHandle>
}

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
uniform float uSpin;
uniform float uCalm;
uniform float uRunes;
uniform vec3 uColor;
uniform vec3 uHot;
varying vec2 vUv;
#define TAU 6.28318530718
${GLSL_HASH}
${GLSL_SDF}

// 0..1 clockwise from 12 o'clock: layers draw on like a pen around a dial
float ang01(vec2 p) { return fract(0.25 - atan(p.y, p.x) / TAU); }
float stage(float start, float len) { return clamp((uProgress - start) / len, 0.0, 1.0); }
float sweep(float a, float k) {
  float s = 1.0 - smoothstep(k - 0.004, k + 0.002, a);
  return mix(s, k, uCalm) * step(0.0001, k);
}
float penTip(float a, float k) {
  return (1.0 - uCalm) * step(0.0001, k) * step(k, 0.9995) * exp(-abs(a - k) * 90.0);
}
float ringAA(float r, float R, float w) { return fillAA(abs(r - R) - w); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

// procedural rune in [-1,1]^2: stem + strokes chosen by hash (laboratory-occult, never a real script)
float rune(vec2 g, float id) {
  float d = sdSeg(g, vec2(0.0, -0.9), vec2(0.0, 0.9));
  float h1 = hash11(id * 1.37 + 0.5);
  float h2 = hash11(id * 2.71 + 1.3);
  float h3 = hash11(id * 3.97 + 2.1);
  float h4 = hash11(id * 5.13 + 3.7);
  if (h1 > 0.3) d = min(d, sdSeg(g, vec2(0.0, 0.9), vec2(h2 > 0.5 ? 0.7 : -0.7, 0.3)));
  if (h2 > 0.35) d = min(d, sdSeg(g, vec2(0.0, -0.15), vec2(h3 > 0.5 ? 0.7 : -0.7, -0.75)));
  if (h3 > 0.55) d = min(d, sdSeg(g, vec2(-0.6, 0.1), vec2(0.6, 0.1)));
  if (h4 > 0.62) d = min(d, abs(length(g - vec2(0.0, h1 > 0.5 ? -0.45 : 0.45)) - 0.26));
  if (h4 < 0.22) d = min(d, sdSeg(g, vec2(-0.7, 0.9), vec2(0.7, 0.9)));
  return d;
}

void main() {
  vec2 p = (vUv * 2.0 - 1.0) * 1.12;
  float r = length(p);
  if (r > 1.1) discard;
  float a = ang01(p);
  float t = uTime;
  float spin = uSpin * (1.0 - uCalm);
  float ign = smoothstep(0.8, 1.0, uProgress);
  float lit = 0.0;
  float etch = 0.0;
  float tip = 0.0;

  // 1 — outer double ring
  float k1 = stage(0.0, 0.28);
  float o1 = ringAA(r, 0.95, 0.0065) + ringAA(r, 0.905, 0.0026);
  lit += o1 * sweep(a, k1);
  etch += o1;
  tip += penTip(a, k1) * (1.0 - smoothstep(0.0, 0.05, abs(r - 0.95)));

  // 2 — measurement dial, slow counter-rotation, a major tick every 6
  float k2 = stage(0.08, 0.3);
  float cell = fract(a + t * 0.006 * spin) * 120.0;
  float major = 1.0 - step(0.5, mod(floor(cell), 6.0));
  float tl = mix(0.02, 0.046, major);
  float dArc = abs(fract(cell) - 0.5) * TAU * r / 120.0 - mix(0.0021, 0.0034, major);
  float dRad = abs(r - (0.888 - tl * 0.5)) - tl * 0.5;
  float o2 = fillAA(max(dArc, dRad));
  lit += o2 * sweep(a, k2) * 0.8;
  etch += o2 * 0.7;

  // 3 — rune band drifting clockwise; runes ignite one after another
  float k3 = stage(0.16, 0.3);
  float o3 = ringAA(r, 0.835, 0.0024) + ringAA(r, 0.705, 0.0024);
  lit += o3 * sweep(a, k3);
  etch += o3;
  float aR = fract(a - t * 0.004 * spin);
  float n = uRunes;
  float id = floor(aR * n);
  vec2 g = vec2((fract(aR * n) - 0.5) * TAU * 0.77 / n, r - 0.77) / 0.048;
  float glyph = fillAA(rune(g, id + uSeed * 17.0) * 0.048 - 0.0042);
  glyph *= step(abs(g.x), 1.25) * step(abs(g.y), 1.25);
  float tOn = 0.24 + 0.4 * (id / n);
  float on = mix(smoothstep(tOn, tOn + 0.03, uProgress), smoothstep(0.24, 0.64, uProgress), uCalm);
  float flare = (1.0 - uCalm) * step(tOn, uProgress) * exp(-(uProgress - tOn) * 28.0);
  float flicker = mix(0.8 + 0.2 * sin(t * 2.3 + id * 1.9), 1.0, uCalm);
  lit += glyph * on * (flicker + flare * 2.5);
  etch += glyph * 0.55;

  // 4 — dashed ring rotating against the runes
  float k4 = stage(0.32, 0.25);
  float fd = fract(fract(a + t * 0.035 * spin) * 7.0);
  float dDash = (fd < 0.68 ? max(-fd, fd - 0.68) : min(fd - 0.68, 1.0 - fd)) * TAU * r / 7.0;
  float o4 = fillAA(max(dDash, abs(r - 0.635) - 0.0095));
  lit += o4 * sweep(a, k4) * 1.1;
  etch += o4 * 0.5;

  // 5 — heptagram {7/3}, drawn stroke by stroke with a pen tip
  vec2 q = rot(-t * 0.01 * spin) * p;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float th0 = TAU * fi / 7.0;
    float th1 = TAU * mod(fi + 3.0, 7.0) / 7.0;
    vec2 A = 0.6 * vec2(sin(th0), cos(th0));
    vec2 B = 0.6 * vec2(sin(th1), cos(th1));
    float kk = stage(0.42 + fi * 0.045, 0.06);
    vec2 pa = q - A, ba = B - A;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    float seg = fillAA(length(pa - ba * h) - 0.0042);
    float drawn = mix(1.0 - smoothstep(kk - 0.01, kk, h), kk, uCalm) * step(0.0001, kk);
    lit += seg * drawn;
    etch += seg * 0.7;
    tip += (1.0 - uCalm) * step(0.0001, kk) * step(kk, 0.999) * exp(-length(q - mix(A, B, kk)) * 55.0);
  }

  // 6 — inner rings, core sigil
  float k6 = stage(0.72, 0.12);
  float o6 = ringAA(r, 0.37, 0.003) + ringAA(r, 0.335, 0.0017) + ringAA(r, 0.14, 0.0038);
  lit += o6 * sweep(a, k6);
  etch += o6;
  lit += fillAA(r - 0.035) * smoothstep(0.76, 0.86, uProgress) * 1.6;

  // ignition spreads from the core outward
  float hotMix = ign * (1.0 - smoothstep(ign * 1.3 - 0.4, ign * 1.3, r));
  vec3 col = mix(uColor, uHot, clamp(hotMix + ign * 0.2, 0.0, 1.0));
  float energy = (1.0 - smoothstep(0.0, 0.95, r)) * (0.03 + 0.11 * ign) * smoothstep(0.05, 0.35, uProgress);
  energy *= mix(0.85 + 0.15 * sin(t * 1.7 - r * 9.0), 1.0, uCalm);
  float halo = step(0.95, r) * exp(-(r - 0.95) * 22.0) * k1 * (0.1 + 0.45 * ign);

  vec3 outc = col * (lit * (1.0 + 2.4 * ign) + energy + halo) + uHot * tip * 2.2 + uColor * etch * 0.055;
  gl_FragColor = vec4(outc * uIntensity, 1.0);
  ${GLSL_OUTPUT}
}`

export function RitualCircle({
  radius = 2,
  progress,
  intensity,
  seed = 1,
  color = FX_COLORS.violet,
  hotColor = FX_COLORS.ecto,
  runes = 18,
  spin = 1,
  upright = false,
  position,
  rotation,
  ref,
}: RitualCircleProps) {
  const calm = useReducedMotion()
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uSeed: { value: 1 },
      uSpin: { value: 1 },
      uCalm: { value: 0 },
      uRunes: { value: 18 },
      uColor: { value: new Color() },
      uHot: { value: new Color() },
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
    uniforms.uSpin.value = spin
    uniforms.uRunes.value = Math.max(6, Math.round(runes))
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uColor.value.set(color)
    uniforms.uHot.value.set(hotColor)
  }, [uniforms, seed, spin, runes, calm, color, hotColor])
  useImperativeHandle(ref, () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity }), [uniforms])

  useFrame(({ clock }) => {
    uniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
  })

  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geometry} material={material} scale={radius} rotation-x={upright ? 0 : -Math.PI / 2} />
    </group>
  )
}
