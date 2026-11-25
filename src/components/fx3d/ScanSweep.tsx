/**
 * ScanSweep — product-recognition scanner (CLAUDE.md §3.1 "camera framing guides, scanning particles,
 * product recognition feedback", docs/04 §11.1 steps 2–4).
 * A laboratory graph-paper frame with corner brackets and a horizontal beam with a motion trail; grid
 * cells and dust light up as the beam passes. Give it the real segmentation `mask` (cutout alpha) and the
 * beam traces the actual product silhouette; `lock` snaps the brackets in and outlines the silhouette —
 * fire it only when recognition really finished (docs/04 §11.1: reflect real processing states).
 *  - progress: frame materialises from the centre (0..1)
 *  - sweep: beam height 0 (bottom)..1 (top); leave undefined for an automatic ping-pong while scanning
 *  - lock: 0..1 recognition lock-on
 * Reduced motion: no moving beam; the frame and lock states remain.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, Color, DoubleSide, PlaneGeometry, ShaderMaterial, type ColorRepresentation, type Texture } from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT, GLSL_SDF } from '@/engine/shaders/glsl'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'
import { EctoParticles, type EctoHandle } from './EctoParticles'

type V3 = [number, number, number]

export interface ScanHandle extends FxHandle {
  /** beam height 0..1; negative = automatic ping-pong */
  sweep: number
  /** recognition lock-on 0..1 */
  lock: number
}

export interface ScanSweepProps {
  width?: number
  height?: number
  progress?: number
  sweep?: number
  lock?: number
  /** product cutout (alpha = product) in the frame's uv space */
  mask?: Texture | null
  intensity?: number
  /** beam colour (default Ectoplasm) */
  color?: ColorRepresentation
  /** grid + bracket colour (default Ghost Violet) */
  gridColor?: ColorRepresentation
  /** scanning dust (default true) */
  particles?: boolean
  /** auto-sweep speed multiplier */
  speed?: number
  position?: V3
  rotation?: V3
  ref?: Ref<ScanHandle>
}

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const fragmentShader = /* glsl */ `
uniform float uProgress;
uniform float uLock;
uniform float uBeam;
uniform float uBeamDir;
uniform float uIntensity;
uniform float uAspect;
uniform float uCalm;
uniform float uHasMask;
uniform vec2 uTexel;
uniform vec3 uColor;
uniform vec3 uGrid;
uniform sampler2D uMask;
varying vec2 vUv;
${GLSL_SDF}
float gridLine(float c, float s, float w) { return fillAA(abs(fract(c / s + 0.5) - 0.5) * s - w); }
void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  float R = uProgress * 0.9;
  float rev = 1.0 - smoothstep(R - 0.14, R, length(p));
  float minor = max(gridLine(p.x, 1.0 / 24.0, 0.0006), gridLine(p.y, 1.0 / 24.0, 0.0006));
  float major = max(gridLine(p.x, 1.0 / 6.0, 0.0013), gridLine(p.y, 1.0 / 6.0, 0.0013));
  float by = uv.y - uBeam;
  float beamOn = (1.0 - uCalm) * step(0.001, uProgress);
  float near = exp(-abs(by) * 11.0) * beamOn;
  float beamCore = exp(-abs(by) * 240.0);
  float trail = step(0.0, -by * uBeamDir) * exp(-abs(by) * 13.0);
  float edgeFade = smoothstep(0.0, 0.04, uv.x) * smoothstep(0.0, 0.04, 1.0 - uv.x);
  float gridA = (minor * 0.08 + major * 0.16 + (minor * 0.5 + major * 0.7) * near) * rev * mix(1.0, 0.45, uLock);

  float inset = 0.05 * uLock;
  vec2 hs = vec2(uAspect, 1.0) * 0.5 - 0.035 - inset;
  vec2 ap = abs(p);
  float L = 0.11;
  float dB = min(sdSeg(ap, vec2(hs.x - L, hs.y), hs), sdSeg(ap, vec2(hs.x, hs.y - L), hs));
  float brackets = fillAA(dB - 0.0045) * smoothstep(0.0, 0.35, uProgress);

  float edge = 0.0;
  float inside = 0.0;
  if (uHasMask > 0.5) {
    inside = texture2D(uMask, uv).a;
    float mx = texture2D(uMask, uv + vec2(uTexel.x, 0.0)).a - texture2D(uMask, uv - vec2(uTexel.x, 0.0)).a;
    float my = texture2D(uMask, uv + vec2(0.0, uTexel.y)).a - texture2D(uMask, uv - vec2(0.0, uTexel.y)).a;
    edge = clamp(length(vec2(mx, my)) * 1.5, 0.0, 1.0);
  }

  vec3 col = uGrid * gridA;
  col += uColor * (beamCore * 2.4 + trail * 0.28) * beamOn * rev * edgeFade;
  col += uColor * edge * (near * 2.4 + uLock * 1.3);
  col += uColor * inside * near * 0.16;
  col += mix(uGrid * 1.4, uColor, uLock) * brackets * (1.0 + uLock);
  gl_FragColor = vec4(col * uIntensity, 1.0);
  ${GLSL_OUTPUT}
}`

export function ScanSweep({
  width = 1.6,
  height = 2.2,
  progress,
  sweep,
  lock,
  mask = null,
  intensity,
  color = FX_COLORS.ecto,
  gridColor = FX_COLORS.violet,
  particles = true,
  speed = 1,
  position,
  rotation,
  ref,
}: ScanSweepProps) {
  const calm = useReducedMotion()
  const uniforms = useMemo(
    () => ({
      uProgress: { value: 0 },
      uLock: { value: 0 },
      uSweepIn: { value: -1 },
      uBeam: { value: 0.5 },
      uBeamDir: { value: 1 },
      uIntensity: { value: 1 },
      uAspect: { value: 1 },
      uCalm: { value: 0 },
      uHasMask: { value: 0 },
      uTexel: { value: [1 / 256, 1 / 256] },
      uColor: { value: new Color() },
      uGrid: { value: new Color() },
      uMask: { value: null as Texture | null },
    }),
    [],
  )
  const geometry = useMemo(() => new PlaneGeometry(1, 1), [])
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
  useUniformProp(uniforms.uLock, lock)
  useUniformProp(uniforms.uSweepIn, sweep)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uAspect.value = width / height
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uColor.value.set(color)
    uniforms.uGrid.value.set(gridColor)
    uniforms.uMask.value = mask
    uniforms.uHasMask.value = mask ? 1 : 0
    const img = mask?.image as { width?: number; height?: number } | undefined
    uniforms.uTexel.value = [1 / (img?.width || 256), 1 / (img?.height || 256)]
  }, [uniforms, width, height, calm, color, gridColor, mask])
  useImperativeHandle(
    ref,
    () =>
      uniformHandle({
        progress: uniforms.uProgress,
        intensity: uniforms.uIntensity,
        sweep: uniforms.uSweepIn,
        lock: uniforms.uLock,
      }),
    [uniforms],
  )

  const dust = useRef<EctoHandle>(null)
  useFrame(({ clock }) => {
    const t = (calm ? CALM_TIME : clock.elapsedTime) * speed * 1.25
    const manual = uniforms.uSweepIn.value
    if (manual >= 0) {
      uniforms.uBeamDir.value = manual >= uniforms.uBeam.value ? 1 : -1
      uniforms.uBeam.value = manual
    } else {
      uniforms.uBeam.value = 0.5 + 0.46 * Math.cos(t)
      uniforms.uBeamDir.value = Math.sin(t) > 0 ? -1 : 1
    }
    if (dust.current) {
      dust.current.progress = uniforms.uProgress.value * (calm ? 0.5 : 1)
      dust.current.scan = (uniforms.uBeam.value - 0.5) * height
    }
  })

  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geometry} material={material} scale={[width, height, 1]} renderOrder={5} />
      {particles && (
        <EctoParticles ref={dust} mode="scan" area={[width * 0.5, height * 0.5, 0.25]} count={320} size={0.032} speed={0.6} color={color} />
      )}
    </group>
  )
}
