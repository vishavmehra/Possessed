/**
 * Possession glitch (FX-003, docs/13 §14.2: RGB split + scanline jitter, ~300 ms) as a `postprocessing` Effect.
 * `amount` is the pulse envelope (0 = off) and `step` picks one of a few deterministic band layouts, so the
 * same progress always renders the same frame. Luminance is preserved (pixels move, nothing flashes).
 * `calm` (reduced motion) replaces displacement with a restrained violet tint (docs/10 §12.2).
 */
import { Effect, EffectAttribute } from 'postprocessing'
import { Color, Uniform } from 'three'
import { FX_COLORS } from './glsl'

const fragmentShader = /* glsl */ `
uniform float uAmount;
uniform float uStep;
uniform float uSeed;
uniform float uCalm;
uniform vec3 uTint;
float gh(float n) { return fract(sin(n * 91.3458 + uSeed * 7.13) * 47453.5453); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uAmount <= 0.0) { outputColor = inputColor; return; }
  if (uCalm > 0.5) { outputColor = vec4(mix(inputColor.rgb, inputColor.rgb * 0.85 + uTint * 0.15, uAmount), inputColor.a); return; }
  float band = floor(uv.y * 16.0 + gh(uStep) * 4.0);
  float bandOn = step(0.6, gh(band * 13.7 + uStep * 7.1));
  float shift = (gh(band * 3.1 + uStep * 3.3) - 0.5) * 0.09 * uAmount * bandOn;
  float line = floor(uv.y * resolution.y * 0.5);
  shift += (gh(line * 0.37 + uStep) - 0.5) * 0.004 * uAmount;
  vec2 st = vec2(uv.x + shift, uv.y);
  float split = 0.011 * uAmount * (0.6 + bandOn);
  float r = texture2D(inputBuffer, st + vec2(split, 0.0)).r;
  vec4 g = texture2D(inputBuffer, st);
  float b = texture2D(inputBuffer, st - vec2(split, 0.0)).b;
  outputColor = vec4(r, g.g, b, g.a);
}`

export class GlitchPulseEffect extends Effect {
  constructor(seed = 0) {
    super('GlitchPulseEffect', fragmentShader, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ['uAmount', new Uniform(0)],
        ['uStep', new Uniform(0)],
        ['uSeed', new Uniform(seed)],
        ['uCalm', new Uniform(0)],
        ['uTint', new Uniform(new Color(FX_COLORS.violet))],
      ]),
    })
  }

  /** progress 0..1 of one pulse → envelope + jitter step (call every frame; no allocation) */
  setPulse(progress: number, calm: boolean) {
    const p = Math.min(1, Math.max(0, progress))
    this.uniforms.get('uAmount')!.value = p > 0 && p < 1 ? Math.pow(Math.sin(Math.PI * p), 0.6) : 0
    this.uniforms.get('uStep')!.value = Math.floor(p * 8)
    this.uniforms.get('uCalm')!.value = calm ? 1 : 0
  }
}
