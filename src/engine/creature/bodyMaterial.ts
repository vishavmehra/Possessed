/**
 * Body material: the product cutout, exactly as photographed (no tone mapping — product identity, docs/04 §6),
 * plus a silhouette rim light (key violet from the upper right, ecto fill from the lower left), a contact shade at
 * the base, sleep desaturation, the Midnight blood tint, and a faint ectoplasm aura outside the silhouette.
 * Texture contract: premultiplied alpha, flipY = false (uv y down), sRGB.
 */
import * as THREE from 'three'
import { TOKENS, color } from './palette'

const vertexShader = /* glsl */ `
attribute float aH;
varying vec2 vUv;
varying float vH;
void main() {
  vUv = uv;
  vH = aH;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform float uAspect;
uniform float uRimR;
uniform vec2 uKeyDir;
uniform vec3 uKeyRim;
uniform vec3 uFillRim;
uniform vec3 uCursedRim;
uniform vec3 uGlow;
uniform float uGlowAmt;
uniform float uAwake;
uniform float uCursed;
uniform float uRimAmt;
varying vec2 vUv;
varying float vH;

float alphaAt(vec2 uv) {
  vec2 inb = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return texture2D(uMap, uv).a * inb.x * inb.y;
}

void main() {
  vec4 tex = texture2D(uMap, vUv);
  vec2 inb = step(vec2(0.0), vUv) * step(vUv, vec2(1.0));
  tex *= inb.x * inb.y;
  float a = tex.a;
  vec3 col = a > 1e-4 ? tex.rgb / a : vec3(0.0);

  // silhouette analysis: 8 taps for the inner rim band + 8 wider taps for the outer aura
  vec2 r1 = vec2(uRimR / uAspect, uRimR);
  float minA = 1.0;
  vec2 g = vec2(0.0);
  float halo = 0.0;
  for (int i = 0; i < 8; i++) {
    float ang = float(i) * 0.7853982 + 0.3927;
    vec2 d = vec2(cos(ang), sin(ang));
    float s1 = alphaAt(vUv + d * r1);
    minA = min(minA, s1);
    g += d * s1;
    halo += alphaAt(vUv + d * r1 * 1.9);
  }
  halo *= 0.125;
  // outward normal in screen space (uv is y-down): points toward transparency
  vec2 n = -vec2(g.x, -g.y);
  float nl = length(n);
  n = nl > 1e-4 ? n / nl : vec2(0.0);
  float edge = a * (1.0 - minA);
  float key = pow(max(dot(n, uKeyDir), 0.0), 1.4);
  float fill = pow(max(dot(n, -uKeyDir), 0.0), 2.0);

  // grounding: contact shade at the base, a breath of top light
  col *= mix(0.7, 1.0, smoothstep(0.0, 0.22, vH)) * (1.0 + 0.05 * smoothstep(0.55, 1.0, vH));

  // asleep: desaturate + dim (the soul is out)
  float sleep = 1.0 - uAwake;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum) * 0.78, sleep * 0.4);

  // midnight: blood tint
  col = mix(col, col * vec3(0.9, 0.38, 0.46), uCursed * 0.5);

  vec3 keyC = mix(uKeyRim, uCursedRim, uCursed);
  col += keyC * edge * key * uRimAmt * (0.45 + 0.55 * uAwake);
  col += uFillRim * edge * fill * uRimAmt * 0.35 * uAwake * (1.0 - uCursed);

  float aura = (1.0 - a) * smoothstep(0.02, 0.75, halo) * uGlowAmt;
  vec3 glowC = mix(uGlow, uCursedRim, uCursed);
  vec4 outc = vec4(col * a, a);
  outc.rgb += glowC * aura * 0.45;
  outc.a = min(1.0, outc.a + aura * 0.12 * (1.0 - a));
  gl_FragColor = linearToOutputTexel(outc);
}
`

export interface BodyUniforms {
  [k: string]: THREE.IUniform
  uMap: THREE.IUniform<THREE.Texture | null>
  uAspect: THREE.IUniform<number>
  uRimR: THREE.IUniform<number>
  uKeyDir: THREE.IUniform<THREE.Vector2>
  uKeyRim: THREE.IUniform<THREE.Color>
  uFillRim: THREE.IUniform<THREE.Color>
  uCursedRim: THREE.IUniform<THREE.Color>
  uGlow: THREE.IUniform<THREE.Color>
  uGlowAmt: THREE.IUniform<number>
  uAwake: THREE.IUniform<number>
  uCursed: THREE.IUniform<number>
  uRimAmt: THREE.IUniform<number>
}

export function createBodyMaterial(map: THREE.Texture, aspect: number): THREE.ShaderMaterial & { uniforms: BodyUniforms } {
  const uniforms: BodyUniforms = {
    uMap: { value: map },
    uAspect: { value: aspect },
    uRimR: { value: 0.016 },
    uKeyDir: { value: new THREE.Vector2(0.62, 0.78).normalize() },
    uKeyRim: { value: color(TOKENS.violet).multiplyScalar(1.15) },
    uFillRim: { value: color(TOKENS.ecto) },
    uCursedRim: { value: color(TOKENS.blood).multiplyScalar(1.2) },
    uGlow: { value: color(TOKENS.ecto) },
    uGlowAmt: { value: 0.35 },
    uAwake: { value: 1 },
    uCursed: { value: 0 },
    uRimAmt: { value: 0.75 },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  mat.toneMapped = false
  return mat as THREE.ShaderMaterial & { uniforms: BodyUniforms }
}
