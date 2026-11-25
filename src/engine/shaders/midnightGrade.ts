/**
 * Midnight Mode grade (CLAUDE.md §4.7 "blood-red palette") as a `postprocessing` Effect. Runs after tone
 * mapping (display-referred, 0..1): luminance is remapped onto Blood Pop, highlights burn toward Bone, blacks
 * are crushed and the vignette closes in. A trace of the original hue survives so glowing eyes still read.
 * `amount` 0 = untouched, 1 = full grade. Pure helpers below are DOM-free (unit-tested).
 */
import { Effect } from 'postprocessing'
import { Color, Uniform } from 'three'
import { FX_COLORS } from './glsl'

const fragmentShader = /* glsl */ `
uniform float uAmount;
uniform vec3 uBlood;
uniform vec3 uBone;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uAmount <= 0.0) { outputColor = inputColor; return; }
  vec3 c = inputColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 g = mix(uBlood * l * 1.3, uBone * l, smoothstep(0.55, 1.0, l));
  g = pow(max(g, 0.0), vec3(1.12));
  g = mix(g, c * vec3(1.0, 0.45, 0.5), 0.16);
  float vig = 1.0 - smoothstep(0.28, 0.82, length((uv - 0.5) * vec2(1.15, 1.0)));
  g *= mix(1.0, 0.3 + 0.7 * vig, 0.85);
  outputColor = vec4(mix(c, g, uAmount), inputColor.a);
}`

export class MidnightGradeEffect extends Effect {
  constructor() {
    super('MidnightGradeEffect', fragmentShader, {
      uniforms: new Map<string, Uniform>([
        ['uAmount', new Uniform(0)],
        ['uBlood', new Uniform(new Color(FX_COLORS.blood))],
        ['uBone', new Uniform(new Color(FX_COLORS.bone))],
      ]),
    })
  }

  set amount(v: number) {
    this.uniforms.get('uAmount')!.value = Math.min(1, Math.max(0, v))
  }
}

/** Move `current` toward `target` at 1/`seconds` per second (linear, never overshoots). */
export function approach(current: number, target: number, dt: number, seconds: number): number {
  if (!(seconds > 0) || !(dt > 0)) return seconds > 0 ? current : target
  const step = dt / seconds
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step)
}

/** smoothstep easing for the displayed amount */
export const easeAmount = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}
