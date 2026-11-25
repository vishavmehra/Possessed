/**
 * Holographic foil (CLAUDE.md §3.2 collectible personality cards, §5.5 "holographic foil", docs/02 §7).
 * Framework-free three.js material, so cards, AR and the reel renderer can all use it.
 * The spectrum is the brand ramp (violet → blood → candy → ecto → bone), never a generic rainbow; it shifts
 * with the view angle (reflection vector), so tilting the card is the animation — no time needed.
 *  - pattern 'prism': fine diffraction grating; 'glitter': flakes that catch light at different angles.
 *  - cursed: blood/violet ramp + thin vein cracks (Cursed variants, Midnight Mode).
 *  - uProgress drives a white glint sweeping across the card (reveal moments, GSAP).
 * Optional `map` (card art) is screen-blended under the foil.
 */
import { Color, DoubleSide, ShaderMaterial, type Texture } from 'three'
import { FX_COLORS, GLSL_BRAND_RAMP, GLSL_HASH, GLSL_OUTPUT } from './glsl'
import { getNoiseTexture } from './noiseTexture'

export type HoloPattern = 'prism' | 'glitter'

export interface HoloFoilOptions {
  map?: Texture | null
  pattern?: HoloPattern
  cursed?: boolean
  transparent?: boolean
}

const RAMP = [FX_COLORS.violet, FX_COLORS.blood, FX_COLORS.candy, FX_COLORS.ecto, FX_COLORS.bone]
const CURSED_RAMP = [FX_COLORS.blood, FX_COLORS.violet, FX_COLORS.crypt, FX_COLORS.blood, FX_COLORS.candy]

const vertexShader = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uIntensity;
uniform float uProgress;
uniform float uSeed;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
${GLSL_HASH}
${GLSL_BRAND_RAMP}
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  if (!gl_FrontFacing) n = -n;
  float facing = clamp(dot(n, v), 0.0, 1.0);
  vec3 r = reflect(-v, n);
  float phase = vUv.x * 0.9 + vUv.y * 0.6 + r.x * 1.7 + r.y * 1.2 + uSeed * 0.37 + uTime * 0.015;
#ifdef PATTERN_GLITTER
  vec2 cell = floor(vUv * 72.0);
  float h = hash21(cell + uSeed);
  float flake = pow(max(0.0, sin(phase * 3.0 + h * 6.2831)), 16.0);
  vec3 foil = brandRamp(phase + h * 0.35) * (0.3 + 1.7 * flake);
#else
  float micro = 0.72 + 0.28 * sin((vUv.x + vUv.y) * 170.0 + phase * 4.0);
  vec3 foil = brandRamp(phase) * micro;
#endif
#ifdef CURSED
  float vn = texture2D(uNoise, vUv * 1.6 + uSeed * 0.13).r;
  float vein = smoothstep(0.47, 0.5, vn) - smoothstep(0.5, 0.53, vn);
  foil = mix(foil * 0.75, uRamp[0] * 2.2, vein);
#endif
  vec3 base = vec3(0.035, 0.03, 0.05);
  float alpha = 1.0;
#ifdef USE_MAP
  vec4 tex = texture2D(uMap, vUv);
  base = tex.rgb;
  alpha = tex.a;
#endif
  float diag = (vUv.x + 1.0 - vUv.y) * 0.5;
  float glint = exp(-pow((diag - mix(-0.25, 1.25, uProgress)) * 7.0, 2.0)) * step(0.001, uProgress) * step(uProgress, 0.999);
  float fres = pow(1.0 - facing, 3.0);
  vec3 col = 1.0 - (1.0 - base) * (1.0 - clamp(foil * uIntensity * 0.85, 0.0, 1.0));
  col += vec3(glint * 1.4) + foil * fres * 0.8 * uIntensity;
  gl_FragColor = vec4(col, alpha);
  ${GLSL_OUTPUT}
}`

export type HoloFoilUniforms = {
  uMap: { value: Texture | null }
  uNoise: { value: Texture }
  uTime: { value: number }
  uIntensity: { value: number }
  uProgress: { value: number }
  uSeed: { value: number }
  uRamp: { value: Color[] }
}

export type HoloFoilShaderMaterial = ShaderMaterial & { uniforms: HoloFoilUniforms }

export function createHoloFoilMaterial({ map = null, pattern = 'prism', cursed = false, transparent = false }: HoloFoilOptions = {}) {
  const defines: Record<string, string> = {}
  if (map) defines.USE_MAP = ''
  if (pattern === 'glitter') defines.PATTERN_GLITTER = ''
  if (cursed) defines.CURSED = ''
  const uniforms: HoloFoilUniforms = {
    uMap: { value: map },
    uNoise: { value: getNoiseTexture() },
    uTime: { value: 0 },
    uIntensity: { value: 1 },
    uProgress: { value: 0 },
    uSeed: { value: 0 },
    uRamp: { value: (cursed ? CURSED_RAMP : RAMP).map((c) => new Color(c)) },
  }
  return new ShaderMaterial({
    uniforms,
    defines,
    vertexShader,
    fragmentShader,
    transparent,
    side: DoubleSide,
  }) as HoloFoilShaderMaterial
}
