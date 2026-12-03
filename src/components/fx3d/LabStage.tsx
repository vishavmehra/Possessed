/**
 * LabStage — the shared cinematic laboratory every 3D screen drops its creatures into (CLAUDE.md §7.1,
 * docs/04 §2, §5.2). Owns: Canvas (quality-tier DPR, neutral tone mapping), camera with a subtle pointer
 * parallax, key/rim lighting, a dark lab floor with markings, LabAtmosphere (backdrop glow, light shafts,
 * dust, ground fog), optional Blender lab dressing (`dressing`, see LabDressing.tsx), the FPS governor and the
 * PostFX preset. Pauses rendering while the tab is hidden or
 * the stage is scrolled off-screen. Falls back to `fallback` when WebGL is unavailable (docs/04 §19).
 *
 *   <LabStage camera={{ position: [0, 1.6, 6], target: [0, 1, 0] }} postfxRef={post}>
 *     <MyCreature />  <RitualCircle ref={circle} />
 *   </LabStage>
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  NeutralToneMapping,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT, GLSL_SDF } from '@/engine/shaders/glsl'
import { getNoiseTexture } from '@/engine/shaders/noiseTexture'
import { CALM_TIME } from './handle'
import { FpsGovernor, useQuality, useQualityTier } from './quality'
import { useInView, usePageVisibility } from './visibility'
import { PostFX, type PostFXHandle, type PostFXProps } from './PostFX'
import { EctoParticles } from './EctoParticles'
import { Smoke } from './Smoke'
import { LabDressing, type LabDressingProps } from './LabDressing'
import { OffscreenScene, compileAhead } from './compileAhead'

type V3 = [number, number, number]

export interface LabStageProps {
  children?: ReactNode
  className?: string
  /** accessible description of what the scene shows (the canvas itself is not readable) */
  label?: string
  camera?: { position?: V3; fov?: number; target?: V3 }
  /**
   * Fit the camera to the stage: called with the canvas aspect (w/h), wins over `camera.position/target`.
   * Use it when a backdrop must keep its framing on a phone and on a wide desktop stage (see hallCamera).
   */
  cameraFit?: (aspect: number) => { position: V3; target: V3 }
  /** backdrop glow, light shafts, dust, ground fog (default true) */
  atmosphere?: boolean
  floor?: boolean
  /**
   * Blender lab kit behind the stage (backdrop room, candles, lamps, shelves, lever...), lazy-loaded GLBs.
   * A preset name, or `{ preset, leverPulled }` (Summon pulls the lever while the specimen lifts).
   * Skipped on the lowest quality tier. When it is on, the stage's own floor plane sinks under the kit's tiles.
   */
  dressing?: LabDressingProps['preset'] | LabDressingProps | false
  /** post-processing preset; pass props to tune it, false to disable (always off on the low tier) */
  postfx?: boolean | Omit<PostFXProps, 'ref'>
  postfxRef?: Ref<PostFXHandle>
  /** camera pointer-parallax strength, 0 = off (always off under reduced motion) */
  parallax?: number
  /** exponential fog density (default 0.05) */
  fog?: number
  /** shown instead of the canvas when WebGL is unavailable */
  fallback?: ReactNode
  /**
   * Decorative backdrops: start the frame loop only once the first scene's shaders are compiled in the background
   * (KHR_parallel_shader_compile), instead of the first frame blocking the page for the whole compile.
   */
  compileFirst?: boolean
}

// ---------------------------------------------------------------------------------------------------------------

const DEFAULT_POS: V3 = [0, 1.7, 6.2]
const DEFAULT_TARGET: V3 = [0, 1.1, 0]
const goal = new Vector3()

function CameraRig({ position, target, parallax, fit }: { position: V3; target: V3; parallax: number; fit?: LabStageProps['cameraFit'] }) {
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  const fitted = useMemo(() => (fit ? fit(aspect) : null), [fit, aspect])
  const [px, py, pz] = fitted?.position ?? position
  const [tx, ty, tz] = fitted?.target ?? target
  useFrame(({ camera, pointer }, delta) => {
    goal.set(px + pointer.x * 0.32 * parallax, py + pointer.y * 0.16 * parallax, pz)
    if (parallax === 0) camera.position.copy(goal)
    else camera.position.lerp(goal, 1 - Math.exp(-Math.min(delta, 0.1) * 2.2))
    camera.lookAt(tx, ty, tz)
  })
  return null
}

/** Rolling-FPS downgrade (see quality.ts). Mount once per Canvas; LabStage already does. */
export function QualityGovernor() {
  const governor = useMemo(() => new FpsGovernor(), [])
  useFrame((_, delta) => {
    const verdict = governor.sample(delta * 1000)
    if (verdict === 'measuring') return
    const s = useQuality.getState()
    s.setFps(governor.lastFps)
    if (verdict === 'downgrade') s.downgrade()
  })
  return null
}

function LabLights() {
  return (
    <>
      <hemisphereLight args={['#2a2438', FX_COLORS.void, 0.5]} />
      <spotLight position={[2.4, 7.5, 4.6]} angle={0.36} penumbra={0.9} intensity={95} distance={24} decay={1.7} color={FX_COLORS.bone} />
      <spotLight position={[-3.4, 3.6, -3]} angle={0.42} penumbra={0.8} intensity={70} distance={14} decay={1.6} color={FX_COLORS.violet} />
      <spotLight position={[3.6, 3.2, -3.2]} angle={0.36} penumbra={0.85} intensity={36} distance={14} decay={1.6} color={FX_COLORS.ecto} />
    </>
  )
}

const markingsFrag = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
${GLSL_SDF}
void main() {
  vec2 p = (vUv - 0.5) * 24.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float rings = fillAA(abs(r - 3.15) - 0.012) + fillAA(abs(r - 3.32) - 0.006) * 0.6 + fillAA(abs(r - 6.0) - 0.01) * 0.5;
  float ticks = fillAA(abs(fract(a / 6.28318 * 72.0 + 0.5) - 0.5) * 6.28318 * r / 72.0 - 0.01) * step(3.36, r) * step(r, 3.6);
  vec2 g = abs(fract(p / 1.5 + 0.5) - 0.5) * 1.5;
  float grid = fillAA(min(g.x, g.y) - 0.006) * 0.35 * step(6.0, r);
  float fade = exp(-r * 0.16);
  gl_FragColor = vec4(uColor * (rings + ticks * 0.7 + grid) * fade * 0.14, 1.0);
  ${GLSL_OUTPUT}
}`

const backdropFrag = /* glsl */ `
uniform vec3 uGlow;
uniform vec3 uVoid;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - vec2(0.5, 0.5)) * vec2(1.6, 1.0);
  float glow = exp(-dot(p, p) * 9.0) * smoothstep(0.3, 0.45, vUv.y);
  gl_FragColor = vec4(uVoid + uGlow * glow, 1.0);
  ${GLSL_OUTPUT}
}`

const plainVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

const shaftVert = /* glsl */ `
varying vec2 vUv;
varying float vFacing;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vFacing = abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`

const shaftFrag = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uColor;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying float vFacing;
void main() {
  float n = texture2D(uNoise, vec2(vUv.x * 3.0 + uTime * 0.004, vUv.y * 0.5 - uTime * 0.012)).r;
  float along = smoothstep(0.0, 0.35, vUv.y) * (0.45 + 0.55 * vUv.y);
  float a = pow(vFacing, 2.2) * along * (0.55 + 0.45 * n) * uIntensity;
  gl_FragColor = vec4(uColor * a * 0.09, 1.0);
  ${GLSL_OUTPUT}
}`

const SHAFTS: { position: V3; rotation: V3; color: string }[] = [
  { position: [0.2, 4.6, -0.6], rotation: [0.08, 0, -0.12], color: FX_COLORS.bone },
  { position: [-2.6, 4.8, -2.4], rotation: [0.1, 0, 0.32], color: FX_COLORS.violet },
  { position: [2.9, 4.8, -2.8], rotation: [0.12, 0, -0.34], color: FX_COLORS.violet },
]

/** Backdrop glow, light shafts, dust motes and ground fog. Part of LabStage; usable alone in other Canvases. */
export function LabAtmosphere({ intensity = 1 }: { intensity?: number }) {
  const calm = useReducedMotion()
  const { shafts } = useQualityTier()
  const res = useMemo(() => {
    const backdropMat = new ShaderMaterial({
      uniforms: { uGlow: { value: new Color(FX_COLORS.violet).multiplyScalar(0.035) }, uVoid: { value: new Color(FX_COLORS.void) } },
      vertexShader: plainVert,
      fragmentShader: backdropFrag,
      depthWrite: false,
    })
    const shaftUniforms = { uNoise: { value: getNoiseTexture() }, uTime: { value: 0 }, uIntensity: { value: 1 } }
    const shaftMats = SHAFTS.map(
      (s) =>
        new ShaderMaterial({
          uniforms: { ...shaftUniforms, uColor: { value: new Color(s.color) } },
          vertexShader: shaftVert,
          fragmentShader: shaftFrag,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          premultipliedAlpha: true,
          side: DoubleSide,
        }),
    )
    return {
      backdropGeo: new PlaneGeometry(70, 34),
      backdropMat,
      shaftGeo: new CylinderGeometry(0.35, 1.7, 9.5, 32, 1, true),
      shaftMats,
      shaftUniforms,
    }
  }, [])
  useEffect(
    () => () => {
      res.backdropGeo.dispose()
      res.backdropMat.dispose()
      res.shaftGeo.dispose()
      res.shaftMats.forEach((m) => m.dispose())
    },
    [res],
  )
  useFrame(({ clock }) => {
    res.shaftUniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
    res.shaftUniforms.uIntensity.value = intensity
  })

  return (
    <>
      <mesh geometry={res.backdropGeo} material={res.backdropMat} position={[0, 6, -16]} renderOrder={-10} />
      {SHAFTS.slice(0, shafts).map((s, i) => (
        <mesh key={i} geometry={res.shaftGeo} material={res.shaftMats[i]} position={s.position} rotation={s.rotation} renderOrder={6} />
      ))}
      <EctoParticles
        mode="drift"
        count={320}
        area={[4.2, 2.3, 3]}
        position={[0, 2.3, -0.8]}
        size={0.022}
        speed={0.35}
        progress={1}
        intensity={0.4 * intensity}
        color={FX_COLORS.bone}
        seed={21}
      />
      <Smoke radius={6} height={0.7} size={3.6} count={12} speed={0.4} progress={1} intensity={0.28 * intensity} glowColor={FX_COLORS.void} seed={8} position={[0, -0.35, -1.5]} />
    </>
  )
}

function LabFloor({ sunk }: { sunk?: boolean }) {
  const res = useMemo(
    () => ({
      geo: new PlaneGeometry(60, 60),
      markGeo: new PlaneGeometry(24, 24),
      markMat: new ShaderMaterial({
        uniforms: { uColor: { value: new Color(FX_COLORS.violet) } },
        vertexShader: plainVert,
        fragmentShader: markingsFrag,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
      }),
    }),
    [],
  )
  useEffect(
    () => () => {
      res.geo.dispose()
      res.markGeo.dispose()
      res.markMat.dispose()
    },
    [res],
  )
  return (
    <group rotation-x={-Math.PI / 2}>
      {/* sunk: the dressing's own tiles are the floor now, this plane only carries the dark ground beyond the room */}
      <mesh geometry={res.geo} position-z={sunk ? -0.22 : 0}>
        <meshStandardMaterial color="#110f16" roughness={0.78} metalness={0.2} />
      </mesh>
      <mesh geometry={res.markGeo} material={res.markMat} position={[0, 0, 0.001]} />
    </group>
  )
}

/** compiles the stage's first scene in the background, then lets the frame loop start (LabStage `compileFirst`) */
function CompileFirst({ offscreen, onDone }: { offscreen: boolean; onDone: () => void }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  useEffect(() => {
    let live = true
    const done = () => {
      if (live) onDone()
    }
    try {
      compileAhead(gl, scene, camera, scene, offscreen).then(done, done)
    } catch {
      done()
    }
    // a compile that never reports back (lost context) must not keep the stage dark: start, compiling as before
    const late = window.setTimeout(done, 4000)
    return () => {
      live = false
      window.clearTimeout(late)
    }
  }, [gl, scene, camera, offscreen, onDone])
  return null
}

function DefaultFallback() {
  return (
    <div className="grid h-full w-full place-items-center bg-crypt p-6 text-center">
      <p className="max-w-sm font-mono text-xs uppercase tracking-[0.2em] text-bone/70">
        This browser can’t open the 3D laboratory (WebGL is unavailable). Everything else still works.
      </p>
    </div>
  )
}

export function LabStage({
  children,
  className = '',
  label,
  camera,
  cameraFit,
  atmosphere = true,
  floor = true,
  dressing = false,
  postfx = true,
  postfxRef,
  parallax = 1,
  fog = 0.05,
  fallback,
  compileFirst = false,
}: LabStageProps) {
  const quality = useQualityTier()
  const calm = useReducedMotion()
  const wrap = useRef<HTMLDivElement>(null)
  const visible = usePageVisibility()
  const inView = useInView(wrap)
  const position = camera?.position ?? DEFAULT_POS
  const target = camera?.target ?? DEFAULT_TARGET
  const postfxOn = postfx !== false && quality.postfx
  const dress = dressing ? (typeof dressing === 'string' ? { preset: dressing } : dressing) : null
  const dressed = dress !== null && quality.dressing !== 'none'
  const [compiling, setCompiling] = useState(compileFirst)
  const compiled = useCallback(() => setCompiling(false), [])

  return (
    <div ref={wrap} className={`relative h-full w-full overflow-hidden bg-void ${className}`} role={label ? 'img' : undefined} aria-label={label}>
      <Canvas
        dpr={quality.dpr}
        frameloop={visible && inView && !compiling ? 'always' : 'never'}
        camera={{ position, fov: camera?.fov ?? 34, near: 0.1, far: 90 }}
        gl={{ antialias: !postfxOn, powerPreference: 'high-performance', alpha: false, stencil: false }}
        onCreated={({ gl }) => {
          gl.toneMapping = NeutralToneMapping
          gl.toneMappingExposure = 1
        }}
        fallback={fallback ?? <DefaultFallback />}
      >
        <OffscreenScene value={postfxOn}>
        <color attach="background" args={[FX_COLORS.void]} />
        <fogExp2 attach="fog" args={[FX_COLORS.void, fog]} />
        <CameraRig position={position} target={target} parallax={calm ? 0 : parallax} fit={cameraFit} />
        <LabLights />
        {floor && <LabFloor sunk={dressed} />}
        {atmosphere && <LabAtmosphere />}
        {dressed && dress && <LabDressing {...dress} />}
        <Suspense fallback={null}>{children}</Suspense>
        <QualityGovernor />
        {postfxOn && <PostFX ref={postfxRef} {...(typeof postfx === 'object' ? postfx : {})} />}
        {compiling && <CompileFirst offscreen={postfxOn} onDone={compiled} />}
        </OffscreenScene>
      </Canvas>
    </div>
  )
}
