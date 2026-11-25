/**
 * Face material: analytic (SDF) eyes, brows and mouth drawn on a small quad grid that is deformed with the body,
 * so features stay glued to the product. Resolution independent (crisp in reels, AR and 4K), no texture uploads.
 *
 * The eyelids ARE the product surface: only the eye opening is drawn, so a blink is the packaging itself
 * closing over the eyeball. Lid shading + lash line sell the fold; a socket shade embeds the eye.
 * Coordinates: f-space (face centre origin, y up, unit = face width) — see src/engine/rig/face.ts.
 */
import * as THREE from 'three'
import { FACE_GEOMETRY } from '../rig/face'
import { TOKENS, color } from './palette'

const G = FACE_GEOMETRY

const vertexShader = /* glsl */ `
attribute vec2 aF;
varying vec2 vF;
void main() {
  vF = aF;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uAwake;
uniform float uCursed;
uniform float uEyeStyle;
uniform float uMouthStyle;
uniform vec4 uEyeL;    // cx cy rx ry
uniform vec4 uEyeR;
uniform vec4 uLidL;    // openU openL tilt bulge
uniform vec4 uLidR;
uniform vec4 uIris;    // gazeX gazeY(y up) irisFrac pupilFrac
uniform vec4 uBrowL;   // cx cy rot curve
uniform vec4 uBrowR;
uniform vec2 uBrowSize;
uniform vec4 uMouthA;  // cx cy halfWidth openH
uniform vec4 uMouthB;  // smile round teeth tongue
uniform float uMouthAsym;
uniform vec3 uIrisColor;
uniform vec3 uGlowColor;
uniform vec3 uInk;
uniform vec3 uBone;
uniform vec3 uSclera;
uniform vec3 uMouthIn;
uniform vec3 uMouthDeep;
uniform vec3 uTongue;
uniform vec3 uLip;
varying vec2 vF;

const float LINE = ${G.line.toFixed(4)};
const float CORNER = ${G.mouth.cornerLift.toFixed(4)};
const float ASYM = ${G.mouth.asymLift.toFixed(4)};
const float ARCH = ${(G.brow.archStep / G.brow.halfLen).toFixed(4)};

float cover(float d) {
  float w = max(fwidth(d), 1e-5) * 0.85;
  return 1.0 - smoothstep(-w, w, d);
}
float coverSoft(float d, float s) {
  float w = max(fwidth(d) * 0.85, s);
  return 1.0 - smoothstep(-w, w, d);
}
void over(inout vec4 dst, vec3 c, float a) {
  dst = vec4(c * a, a) + dst * (1.0 - a);
}
float sdEllipse(vec2 p, vec2 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k1 < 1e-6 ? -min(r.x, r.y) : k0 * (k0 - 1.0) / k1;
}
// horizontal almond (vesica) with half-width rx and half-height ry (rx > ry)
float sdAlmond(vec2 p, float rx, float ry) {
  float r = 0.5 * (ry + rx * rx / ry);
  float d = max(0.5 * (rx * rx / ry - ry), 1e-4);
  vec2 q = abs(p.yx);
  float b = sqrt(max(r * r - d * d, 0.0));
  return ((q.y - b) * d > q.x * b) ? length(q - vec2(0.0, b)) : length(q - vec2(-d, 0.0)) - r;
}
// 4-point sparkle: (sqrt|x| + sqrt|y|)^2 = r  (tips at distance r on the axes)
float sdStar4(vec2 p, float r) {
  p = abs(p);
  float s = sqrt(p.x) + sqrt(p.y);
  return s * s - r;
}

// ───────── eye ─────────
void eye(inout vec4 acc, vec2 p, vec4 E, vec4 L, float side) {
  vec2 q = p - E.xy;
  float rx = E.z;
  float ry = E.w;
  if (length(q) > max(rx, ry) + 0.1) return;
  float style = uEyeStyle;
  bool isSharp = abs(style - 2.0) < 0.5;
  bool isHollow = abs(style - 5.0) < 0.5;
  bool isButton = abs(style - 6.0) < 0.5;

  // socket shade: embeds the eye into the product
  float dS0 = isSharp ? sdAlmond(q, rx, ry) : sdEllipse(q, vec2(rx, ry));
  float sock = (1.0 - smoothstep(0.0, 0.07, dS0)) * step(0.0, dS0);
  over(acc, vec3(0.0), sock * 0.16 * uAwake);

  if (isButton) {
    // sewn-on button: squashes shut instead of blinking
    float open = max(L.x, 0.06);
    float rB = min(rx, ry) * 0.9;
    vec2 qb = vec2(q.x, q.y / mix(0.14, 1.0, open));
    float dB = length(qb) - rB;
    // drop shadow
    over(acc, vec3(0.0), coverSoft(length(q - vec2(0.008, -0.014)) - rB, 0.012) * 0.35);
    float body = cover(dB);
    float rad = clamp(length(qb) / rB, 0.0, 1.0);
    vec3 bc = uIrisColor * mix(0.62, 0.32, rad);
    bc = mix(bc, bc * 1.6 + 0.05, smoothstep(0.78, 0.9, rad) * (1.0 - smoothstep(0.92, 1.0, rad)));
    over(acc, bc, body);
    // 4 holes, parallax with gaze
    vec2 g = uIris.xy * rB * 0.12;
    float holes = 1e3;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i == 0 || i == 3 ? -0.27 : 0.27, i < 2 ? 0.27 : -0.27) * rB;
      holes = min(holes, length(qb - g - o) - rB * 0.11);
    }
    // stitched thread: an X between the holes
    vec2 qt = qb - g;
    float t1 = abs(qt.x - qt.y) * 0.7071 - rB * 0.035;
    float t2 = abs(qt.x + qt.y) * 0.7071 - rB * 0.035;
    float thread = max(min(t1, t2), max(abs(qt.x), abs(qt.y)) - rB * 0.3);
    over(acc, uInk, cover(holes) * body);
    over(acc, mix(uBone, uGlowColor, uCursed), cover(thread) * body);
    // rim highlight + outline
    over(acc, vec3(1.0), cover(abs(length(qb - vec2(-0.25, 0.3) * rB) - rB * 0.42) - rB * 0.03) * 0.35 * body * step(qb.y, rB));
    over(acc, uInk, cover(abs(dB) - LINE * 0.45));
    // midnight glow
    acc.rgb += uGlowColor * exp(-max(dB, 0.0) / 0.016) * 0.3 * uCursed;
    return;
  }

  float xn = clamp(q.x / rx, -1.0, 1.0);
  float arc = sqrt(max(1.0 - xn * xn, 0.0));
  if (isSharp) arc = pow(arc, 1.35);
  // where the lids meet: a gentle smile-curve, so closed eyes read as peaceful, not as a slot
  float yC = -0.16 * ry - 0.12 * ry * (1.0 - xn * xn);
  float xi = -xn * side; // +1 at the inner corner
  float openU = L.x;
  float openL = L.y;
  float tilt = L.z;
  float bulge = L.w;
  float U = yC + (ry * arc - yC) * openU - tilt * ry * 0.45 * xi * smoothstep(0.0, 0.35, openU);
  float Lo = yC + (-ry * arc - yC) * openL + bulge * ry * 0.6 * (1.0 - xn * xn);
  float dLids = max(q.y - U, Lo - q.y);
  float dOpen = max(dS0, dLids);
  float inOpen = cover(dOpen);

  // lid shading on the product skin (the fold above the opening, a softer one below)
  float lidUp = step(0.0, q.y - U) * cover(dS0 - 0.004);
  float lidDn = step(0.0, Lo - q.y) * cover(dS0 - 0.004);
  over(acc, vec3(0.0), lidUp * (1.0 - smoothstep(0.0, 0.55 * ry, q.y - U)) * 0.24);
  over(acc, vec3(0.0), lidDn * (1.0 - smoothstep(0.0, 0.35 * ry, Lo - q.y)) * 0.12);

  if (inOpen > 0.0) {
    vec2 qn = q / vec2(rx, ry);
    float sph = sqrt(max(1.0 - dot(qn, qn), 0.0));
    float lidShadow = smoothstep(0.0, 0.28 * ry, U - q.y);
    float lowShadow = smoothstep(0.0, 0.14 * ry, q.y - Lo);
    vec3 sclera = uSclera * mix(0.74, 1.0, pow(sph, 0.6)) * mix(0.5, 1.0, lidShadow) * mix(0.86, 1.0, lowShadow);
    sclera = mix(sclera, vec3(0.012, 0.004, 0.006), uCursed * 0.92);
    vec3 col = isHollow ? mix(vec3(0.004, 0.002, 0.006), uIrisColor * 0.08, smoothstep(-0.02, 0.0, dS0)) : sclera;

    // iris + pupil
    float rI = uIris.z * min(rx, ry);
    vec2 maxOff = max(vec2(rx, ry) - vec2(rI) * 0.82, vec2(0.0));
    vec2 ic = uIris.xy * maxOff * 0.92;
    vec2 qi = q - ic;
    float dI = length(qi) - rI;
    float rP = rI * uIris.w;
    float ir = clamp(length(qi) / max(rI, 1e-4), 0.0, 1.0);
    float style0 = style;
    vec3 irisC;
    if (abs(style0 - 3.0) < 0.5) {
      // sparkle: rich coloured iris, dark top / glowing bottom, fibres
      float fib = 0.5 + 0.5 * sin(atan(qi.y, qi.x) * 22.0 + ir * 6.0);
      irisC = mix(uIrisColor * 0.28, uIrisColor * 1.25 + 0.04, smoothstep(0.6, -0.9, qi.y / max(rI, 1e-4)));
      irisC *= mix(0.86, 1.08, fib) * mix(1.0, 0.55, smoothstep(0.82, 1.0, ir));
    } else if (abs(style0 - 4.0) < 0.5) {
      // spiral: hypnotic
      float v = sin(atan(qi.y, qi.x) * 2.0 + log(ir + 0.06) * 8.5 - uTime * 2.4);
      irisC = mix(uInk * 1.2, uIrisColor * 1.15, smoothstep(-0.25, 0.25, v));
      irisC *= mix(1.0, 0.6, smoothstep(0.85, 1.0, ir));
    } else if (isSharp) {
      irisC = mix(uIrisColor * 0.55, uIrisColor * 1.3 + 0.03, smoothstep(0.7, -0.8, qi.y / max(rI, 1e-4)));
      irisC *= mix(1.0, 0.5, smoothstep(0.78, 1.0, ir));
    } else if (isHollow) {
      irisC = col;
    } else {
      // round / sleepy / wide: deep near-black iris with a coloured caustic ring
      vec3 deep = vec3(0.022, 0.014, 0.03);
      float ring = smoothstep(0.45, 0.8, ir) * (1.0 - smoothstep(0.86, 1.0, ir));
      irisC = deep + uIrisColor * (0.22 * ring + 0.32 * ring * smoothstep(0.2, -0.9, qi.y / max(rI, 1e-4)));
    }
    // midnight: an ember iris — hot next to the slit, cooling to dark blood at the rim
    vec3 ember = uGlowColor * mix(1.9, 0.35, smoothstep(0.25, 1.0, ir));
    irisC = mix(irisC, ember, uCursed);
    if (!isHollow) col = mix(col, irisC, cover(dI));

    // pupil
    float dP;
    bool slit = isSharp || uCursed > 0.5;
    if (slit) dP = sdEllipse(qi, vec2(max(rI * (isSharp ? uIris.w : 0.22), 1e-4), rI * 0.86));
    else dP = length(qi) - rP;
    vec3 pupilC = isHollow ? uGlowColor * 1.8 : vec3(0.004, 0.002, 0.004);
    if (isHollow) {
      col += uGlowColor * exp(-max(dP, 0.0) / (rP * 0.9 + 1e-4)) * 0.55;
      col = mix(col, pupilC, cover(dP));
    } else {
      col = mix(col, pupilC, cover(dP) * cover(dI + 0.002));
    }

    // highlights (stay put relative to the iris; small parallax)
    if (!isHollow) {
      float hs = (abs(style0 - 7.0) < 0.5) ? max(rI, min(rx, ry) * 0.42) : rI;
      vec2 h1 = qi - vec2(-0.34, 0.38) * hs;
      float dH1;
      if (abs(style0 - 3.0) < 0.5) {
        float tw = 1.0 + 0.12 * sin(uTime * 3.1 + side);
        float k = hs * 0.46 * tw;
        dH1 = sdStar4(h1 / k, 1.0) * k;
      } else {
        dH1 = sdEllipse(h1, vec2(0.27, 0.22) * hs);
      }
      float dH2 = length(qi - vec2(0.3, -0.33) * hs) - 0.1 * hs;
      float hl = cover(dH1) * 0.95 + cover(dH2) * 0.7;
      col = mix(col, vec3(1.0), clamp(hl, 0.0, 1.0) * (1.0 - uCursed * 0.6));
    }
    over(acc, col, inOpen);
  }

  // outline of the opening (doubles as the closed-eye line) + heavier upper lash line
  float lineW = LINE * (isHollow ? 0.35 : 0.5);
  over(acc, uInk, cover(abs(dOpen) - lineW) * (isHollow ? 0.6 : 1.0));
  float lashT = LINE * 0.62 * (0.45 + 0.55 * (1.0 - xn * xn));
  float dLash = max(abs(q.y - U) - lashT, dS0 - lashT * 0.6);
  over(acc, uInk, cover(dLash) * (1.0 - uCursed * 0.3));

  // midnight eye glow
  acc.rgb += uGlowColor * exp(-max(dOpen, 0.0) / 0.016) * 0.32 * uCursed * smoothstep(0.0, 0.25, openU);
}

// ───────── brow ─────────
void brow(inout vec4 acc, vec2 p, vec4 B, float side) {
  vec2 q = p - B.xy;
  if (length(q) > uBrowSize.x + 0.08) return;
  float cs = cos(-B.z);
  float sn = sin(-B.z);
  q = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
  float hl = uBrowSize.x;
  float xn = clamp(q.x / hl, -1.0, 1.0);
  float arch = B.w * ARCH * hl * (1.0 - xn * xn);
  float xi = -xn * side;
  float th = uBrowSize.y * (0.62 + 0.42 * (xi * 0.5 + 0.5));
  vec2 dv = vec2(max(abs(q.x) - hl, 0.0), q.y - arch);
  float d = length(dv) - th;
  // soft shadow
  vec2 qs = q + vec2(0.0, 0.012);
  float ds = length(vec2(max(abs(qs.x) - hl, 0.0), qs.y - arch)) - th;
  over(acc, vec3(0.0), coverSoft(ds, 0.014) * 0.22 * uAwake);
  vec3 bc = mix(uInk, uInk * 0.6 + uGlowColor * 0.25, uCursed);
  over(acc, bc, cover(d));
}

// ───────── mouth ─────────
void mouth(inout vec4 acc, vec2 p) {
  vec2 q = p - uMouthA.xy;
  float a = uMouthA.z;
  float h = uMouthA.w;
  if (abs(q.x) > a + 0.08 || q.y > h + 0.1 || q.y < -h - 0.12) return;
  float smile = uMouthB.x;
  float rnd = uMouthB.y;
  float teeth = uMouthB.z;
  float tongue = uMouthB.w;
  float ms = uMouthStyle;
  bool ghost = abs(ms - 5.0) < 0.5;
  bool pout = abs(ms - 3.0) < 0.5;
  float xn = clamp(q.x / a, -1.0, 1.0);
  float prof = pow(max(1.0 - xn * xn, 0.0), mix(0.72, 0.5, rnd));
  float corner = smile * CORNER * xn * xn + uMouthAsym * ASYM * xn;
  float mid = corner - smile * 0.01;
  float up = mid + h * mix(0.3, 0.5, rnd) * prof;
  float lo = mid - h * mix(0.7, 0.5, rnd) * prof;
  if (ghost) {
    float w = 0.005 * sin(q.x * 70.0 + uTime * 4.0);
    up += w;
    lo -= w;
  }
  float dX = abs(q.x) - a;
  float dv = max(q.y - up, lo - q.y);
  float dOpen = (dX > 0.0 && dv > 0.0) ? length(vec2(dX, dv)) : max(dX, dv);

  // soft shade under the lower lip
  over(acc, vec3(0.0), coverSoft(abs(q.y - (lo - 0.026)) - 0.008, 0.012) * cover(dX) * 0.1 * (1.0 - xn * xn));

  if (pout) {
    float lipD = dOpen - 0.02 - 0.006 * (1.0 - xn * xn);
    vec3 lc = mix(uLip, uLip * 1.25, smoothstep(0.0, 0.02, q.y - mid));
    over(acc, lc, cover(lipD));
    over(acc, uInk, cover(abs(lipD) - LINE * 0.28) * 0.85);
  }

  float inOpen = cover(dOpen);
  if (inOpen > 0.0 && h > 1e-4) {
    float depth = clamp((up - q.y) / max(up - lo, 1e-4), 0.0, 1.0);
    vec3 col = mix(uMouthIn, uMouthDeep, smoothstep(0.0, 0.9, depth));
    if (ghost) col = vec3(0.003, 0.001, 0.004);
    col = mix(col, uGlowColor * 0.55, uCursed * 0.45 * (1.0 - depth));
    if (!ghost) {
      // tongue
      float loC = -smile * 0.01 - h * mix(0.7, 0.5, rnd);
      float rT = a * 0.62;
      vec2 tc = vec2(0.0, loC - rT * 0.45 + tongue * rT * 0.35);
      float dT = length((q - tc) / vec2(1.0, 0.8)) - rT;
      vec3 tC = uTongue * mix(0.75, 1.05, smoothstep(-rT, rT * 0.4, q.y - tc.y));
      tC *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.006, abs(q.x))) * smoothstep(tc.y - rT, tc.y, q.y);
      col = mix(col, tC, cover(dT) * clamp(tongue * 1.6, 0.0, 1.0));
      // teeth
      float tH = clamp(teeth, 0.0, 1.0) * min(0.032, h * 0.48 + 0.006);
      float upperT = step(0.0, q.y - (up - tH)) * step(abs(q.x), a * 0.82);
      float lowerT = 0.0;
      if (abs(ms - 2.0) < 0.5) lowerT = step(0.0, (lo + tH * 0.75) - q.y) * step(abs(q.x), a * 0.7);
      float teethMask = max(upperT, lowerT) * step(0.001, tH);
      vec3 toothC = uBone * mix(0.8, 1.0, smoothstep(0.0, 0.01, abs(q.y - mid)));
      // tooth gaps
      float gapW = 0.0018;
      float cell = a * 0.26;
      float gaps = 1.0 - smoothstep(gapW, gapW * 2.0, abs(fract(q.x / cell + 0.5) - 0.5) * cell);
      if (abs(ms - 4.0) < 0.5) {
        // gap-tooth: a proud gap between two big front teeth
        gaps = 1.0 - smoothstep(0.004, 0.006, abs(q.x));
        gaps = max(gaps, 1.0 - smoothstep(gapW, gapW * 2.0, abs(abs(q.x) - a * 0.28)));
      }
      bool bigTeeth = abs(ms - 2.0) < 0.5 || abs(ms - 4.0) < 0.5;
      toothC = mix(toothC, toothC * 0.55, gaps * (bigTeeth ? 0.9 : 0.35));
      col = mix(col, toothC, teethMask);
    }
    over(acc, col, inOpen);
  }

  // outline: thicker in the middle, tapering at the corners (doubles as the closed-mouth line)
  if (!ghost) {
    float lw = LINE * (0.36 + 0.24 * (1.0 - xn * xn));
    over(acc, uInk, cover(abs(dOpen) - lw));
    // glossy lower lip
    float gl = cover(abs(lo - q.y - LINE * 1.25) - 0.0035) * cover(abs(q.x) - a * 0.45) * smoothstep(0.004, 0.03, h);
    over(acc, uBone, gl * 0.22);
  } else {
    acc.rgb += uGlowColor * exp(-max(dOpen, 0.0) / 0.03) * 0.35;
    over(acc, vec3(0.003, 0.001, 0.004), coverSoft(abs(dOpen) - LINE * 0.35, 0.004) * 0.85);
  }

  // fangs (style 1) hang from the upper lip, over the lower lip when closed
  if (abs(ms - 1.0) < 0.5 || uCursed > 0.5) {
    for (int i = 0; i < 2; i++) {
      float fx = (i == 0 ? -0.42 : 0.42) * a;
      float fxn = fx / a;
      float fy0 = (smile * CORNER * fxn * fxn + uMouthAsym * ASYM * fxn - smile * 0.01) + h * 0.3 * pow(max(1.0 - fxn * fxn, 0.0), 0.72) + 0.002;
      float fh = 0.036 + 0.01 * (1.0 - step(0.5, abs(ms - 1.0)));
      float fw = 0.013;
      float yy = clamp((fy0 - q.y) / fh, 0.0, 1.0);
      float dF = max(abs(q.x - fx) - fw * (1.0 - yy), max(q.y - fy0, (fy0 - fh) - q.y));
      over(acc, uInk, cover(dF - LINE * 0.3));
      over(acc, uBone, cover(dF + 0.0015));
    }
  }
}

void main() {
  vec2 p = vF;
  vec4 acc = vec4(0.0);
  mouth(acc, p);
  eye(acc, p, uEyeL, uLidL, -1.0);
  eye(acc, p, uEyeR, uLidR, 1.0);
  brow(acc, p, uBrowL, -1.0);
  brow(acc, p, uBrowR, 1.0);
  // asleep: the face sinks back into the packaging a little
  acc *= mix(0.72, 1.0, uAwake);
  gl_FragColor = linearToOutputTexel(acc);
}
`

export interface FaceUniforms {
  [k: string]: THREE.IUniform
  uTime: THREE.IUniform<number>
  uAwake: THREE.IUniform<number>
  uCursed: THREE.IUniform<number>
  uEyeStyle: THREE.IUniform<number>
  uMouthStyle: THREE.IUniform<number>
  uEyeL: THREE.IUniform<THREE.Vector4>
  uEyeR: THREE.IUniform<THREE.Vector4>
  uLidL: THREE.IUniform<THREE.Vector4>
  uLidR: THREE.IUniform<THREE.Vector4>
  uIris: THREE.IUniform<THREE.Vector4>
  uBrowL: THREE.IUniform<THREE.Vector4>
  uBrowR: THREE.IUniform<THREE.Vector4>
  uBrowSize: THREE.IUniform<THREE.Vector2>
  uMouthA: THREE.IUniform<THREE.Vector4>
  uMouthB: THREE.IUniform<THREE.Vector4>
  uMouthAsym: THREE.IUniform<number>
  uIrisColor: THREE.IUniform<THREE.Color>
  uGlowColor: THREE.IUniform<THREE.Color>
  uInk: THREE.IUniform<THREE.Color>
  uBone: THREE.IUniform<THREE.Color>
  uSclera: THREE.IUniform<THREE.Color>
  uMouthIn: THREE.IUniform<THREE.Color>
  uMouthDeep: THREE.IUniform<THREE.Color>
  uTongue: THREE.IUniform<THREE.Color>
  uLip: THREE.IUniform<THREE.Color>
}

export function createFaceMaterial(): THREE.ShaderMaterial & { uniforms: FaceUniforms } {
  const v4 = () => new THREE.Vector4()
  const uniforms: FaceUniforms = {
    uTime: { value: 0 },
    uAwake: { value: 1 },
    uCursed: { value: 0 },
    uEyeStyle: { value: 0 },
    uMouthStyle: { value: 0 },
    uEyeL: { value: v4() },
    uEyeR: { value: v4() },
    uLidL: { value: v4() },
    uLidR: { value: v4() },
    uIris: { value: v4() },
    uBrowL: { value: v4() },
    uBrowR: { value: v4() },
    uBrowSize: { value: new THREE.Vector2(G.brow.halfLen, G.brow.thick) },
    uMouthA: { value: v4() },
    uMouthB: { value: v4() },
    uMouthAsym: { value: 0 },
    uIrisColor: { value: color(TOKENS.violet) },
    uGlowColor: { value: color(TOKENS.blood) },
    uInk: { value: color(TOKENS.ink) },
    uBone: { value: color(TOKENS.bone) },
    uSclera: { value: color('#FBF7EE') },
    uMouthIn: { value: color('#5A1426') },
    uMouthDeep: { value: color('#1A0710') },
    uTongue: { value: color('#E0607A') },
    uLip: { value: color('#C2416A') },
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
  return mat as THREE.ShaderMaterial & { uniforms: FaceUniforms }
}
