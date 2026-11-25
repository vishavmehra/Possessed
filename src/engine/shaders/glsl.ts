/**
 * Shared GLSL chunks + brand palette for every FX shader (CLAUDE.md §5.3 tokens — no other colours).
 * Hashes are sine-free (stable across GPUs), so effects stay deterministic for a given seed and time.
 */

/** Design tokens (CLAUDE.md §5.3). Strings so they can go straight into THREE.Color (sRGB → linear). */
export const FX_COLORS = {
  void: '#0B0A10',
  crypt: '#17141F',
  ecto: '#B6FF3B',
  violet: '#8B5CF6',
  candy: '#FF7A1A',
  blood: '#FF2E63',
  bone: '#F4EFE6',
} as const

export const GLSL_HASH = /* glsl */ `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}
`

/** 3D gradient noise (quintic), fbm and a divergence-free curl field. Needs GLSL_HASH. */
export const GLSL_NOISE = /* glsl */ `
float gnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(hash33(i), f);
  float n100 = dot(hash33(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
  float n010 = dot(hash33(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
  float n110 = dot(hash33(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
  float n001 = dot(hash33(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
  float n101 = dot(hash33(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
  float n011 = dot(hash33(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
  float n111 = dot(hash33(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
             mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
// curl of the potential (gnoise(p), gnoise(p + o1), gnoise(p + o2)) by central differences
vec3 curl3(vec3 p) {
  const float e = 0.12;
  const vec3 o1 = vec3(31.416, 17.853, 5.237);
  const vec3 o2 = vec3(-12.713, 43.107, 21.931);
  vec3 dx = vec3(e, 0.0, 0.0), dy = vec3(0.0, e, 0.0), dz = vec3(0.0, 0.0, e);
  float a_dy = gnoise(p + o2 + dy) - gnoise(p + o2 - dy);
  float a_dz = gnoise(p + o1 + dz) - gnoise(p + o1 - dz);
  float b_dz = gnoise(p + dz) - gnoise(p - dz);
  float b_dx = gnoise(p + o2 + dx) - gnoise(p + o2 - dx);
  float c_dx = gnoise(p + o1 + dx) - gnoise(p + o1 - dx);
  float c_dy = gnoise(p + dy) - gnoise(p - dy);
  return vec3(a_dy - a_dz, b_dz - b_dx, c_dx - c_dy) / (2.0 * e);
}
`

/** Distance helpers with screen-space anti-aliasing (WebGL2 derivatives). */
export const GLSL_SDF = /* glsl */ `
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
// 1 inside (d < 0), 0 outside, ~1px soft edge
float fillAA(float d) { float w = fwidth(d) + 1e-5; return 1.0 - smoothstep(-w, w, d); }
`

/**
 * Cyclic ramp through the brand colours (violet → blood → candy → ecto → bone), for holographic foil.
 * Colours are passed linear (THREE.Color) as uniforms so the palette stays the design-system one.
 */
export const GLSL_BRAND_RAMP = /* glsl */ `
uniform vec3 uRamp[5];
vec3 brandRamp(float x) {
  x = fract(x) * 5.0;
  float i = floor(x);
  float f = smoothstep(0.0, 1.0, fract(x));
  vec3 a = uRamp[0], b = uRamp[1];
  if (i < 0.5) { a = uRamp[0]; b = uRamp[1]; }
  else if (i < 1.5) { a = uRamp[1]; b = uRamp[2]; }
  else if (i < 2.5) { a = uRamp[2]; b = uRamp[3]; }
  else if (i < 3.5) { a = uRamp[3]; b = uRamp[4]; }
  else { a = uRamp[4]; b = uRamp[0]; }
  return mix(a, b, f);
}
`

/** Standard tail: keeps custom shaders consistent with three's tone mapping + output colour space. */
export const GLSL_OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`
