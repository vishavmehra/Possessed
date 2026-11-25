/**
 * PostFX — the house post-processing preset (CLAUDE.md §5.5 film grain ~6 %, §8.1 possession glitch).
 * Order: glitch pulse (RGB split + band jitter, samples the raw scene) → bloom (HDR emissives only) →
 * neutral tone mapping (keeps brand colours honest) → vignette → overlay grain. One merged effect pass.
 * Disabled entirely on the low tier (render cost), where materials tone-map themselves instead.
 * Drive the glitch with the handle: tl.to(post.current, { glitch: 1, duration: 0.3 }) plays ONE pulse
 * (0 → 1 is the whole envelope). Keep pulses ≥ 0.4 s apart. Reduced motion: a violet tint, no displacement.
 * Midnight Mode (§4.7): a blood grade + closing vignette after tone mapping. Omit `midnight` to follow the session
 * (`useMidnight()`, eased over ~1 s; instant under reduced motion) or pass 0..1 to drive it yourself.
 */
import { useEffect, useImperativeHandle, useMemo, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import { useMidnight, useReducedMotion } from '@/state/session'
import { GlitchPulseEffect } from '@/engine/shaders/glitchPulse'
import { MidnightGradeEffect, approach, easeAmount } from '@/engine/shaders/midnightGrade'
import { uniformHandle, useUniformProp } from './handle'
import { useQualityTier } from './quality'

export interface PostFXHandle {
  /** 0..1 progress of one glitch pulse (0 and 1 = no glitch) */
  glitch: number
}

export interface PostFXProps {
  /** bloom strength (default 0.8) */
  bloom?: number
  /** luminance above which things bloom (default 0.6 — only emissive FX, not lit surfaces) */
  bloomThreshold?: number
  /** film grain opacity (default 0.07) */
  grain?: number
  /** vignette darkness (default 0.6) */
  vignette?: number
  glitch?: number
  /** Midnight grade 0..1; omit = follow Midnight Mode from the session store (eased ~1 s) */
  midnight?: number
  seed?: number
  ref?: Ref<PostFXHandle>
}

export function PostFX({ bloom = 0.8, bloomThreshold = 0.6, grain = 0.07, vignette = 0.6, glitch, midnight, seed = 0, ref }: PostFXProps) {
  const quality = useQualityTier()
  const calm = useReducedMotion()
  const effect = useMemo(() => new GlitchPulseEffect(seed), [seed])
  useEffect(() => () => effect.dispose(), [effect])
  const grade = useMemo(() => new MidnightGradeEffect(), [])
  useEffect(() => () => grade.dispose(), [grade])
  const sessionMidnight = useMidnight()
  const eased = useMemo(() => ({ value: sessionMidnight ? 1 : 0 }), []) // eslint-disable-line react-hooks/exhaustive-deps -- start settled
  const pulse = useMemo(() => ({ value: 0 }), [])
  useUniformProp(pulse, glitch)
  useImperativeHandle(ref, () => uniformHandle({ glitch: pulse }), [pulse])
  useFrame((_, dt) => {
    effect.setPulse(pulse.value, calm)
    eased.value = approach(eased.value, sessionMidnight ? 1 : 0, Math.min(dt, 0.1), calm ? 0 : 1)
    grade.amount = midnight ?? easeAmount(eased.value)
  })

  if (!quality.postfx) return null
  return (
    <EffectComposer multisampling={quality.multisampling}>
      <primitive object={effect} />
      <Bloom
        mipmapBlur
        intensity={bloom}
        luminanceThreshold={bloomThreshold}
        luminanceSmoothing={0.25}
        radius={0.72}
        levels={quality.tier === 'high' ? 8 : 6}
      />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <primitive object={grade} />
      <Vignette offset={0.3} darkness={vignette} />
      <Noise blendFunction={BlendFunction.OVERLAY} opacity={grain} />
    </EffectComposer>
  )
}
