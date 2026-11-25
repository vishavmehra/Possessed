/**
 * StitchSeam — a thread sews itself along a 2D/3D path (CLAUDE.md §3.3 "seams sew themselves shut", FX-005).
 * Layout comes from the pure layoutStitches (even spacing, seeded hand-sewn jitter). Rendering:
 *  - the wound: a glowing ectoplasm slit that is open ahead of the needle and closes behind it;
 *  - stitches: one instanced draw; each stitch pulls through (grows across the seam), then cinches (tug)
 *    and cools from fresh ecto glow to bone thread. Several stitches are in flight at once;
 *  - the needle: rides the seam, swinging across once per stitch.
 * Everything is a function of `progress` (0 open wound → 1 sewn shut). Reduced motion: stitches fade in in
 * order, no tug, no needle swing.
 * Limitation: one surface normal for the whole seam (fine for flat/camera-facing seams; per-stitch normals
 * would be needed to wrap a strongly curved mesh).
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type ColorRepresentation,
  type Mesh,
} from 'three'
import { useReducedMotion } from '@/state/session'
import { FX_COLORS, GLSL_OUTPUT } from '@/engine/shaders/glsl'
import { layoutStitches, seamPathToLocal } from '@/engine/particles/seam'
import { mulberry32 } from '@/engine/particles/rng'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'

type V3 = [number, number, number]

export interface StitchSeamProps {
  /** seam path in local space, ≥ 2 points (smoothed with centripetal Catmull-Rom unless smooth=false) */
  path?: V3[]
  /** alternative to `path`: the fusion cut plan's seamPath (normalised to the fused cutout, y down) … */
  seamPath?: readonly { x: number; y: number }[]
  /** … laid onto a cutout plane of this world size [width, height], centred on the origin (default [2, 2]) */
  frame?: [number, number]
  /** surface normal the stitches lie in (default +Z, i.e. facing the camera) */
  normal?: V3
  /** distance between stitches (default 0.12) */
  spacing?: number
  /** stitch length across the seam (default 0.17) */
  stitchLength?: number
  /** thread thickness (default 0.02) */
  thickness?: number
  smooth?: boolean
  /** 0 open wound → 1 sewn shut */
  progress?: number
  intensity?: number
  seed?: number
  /** thread colour (default Bone) */
  color?: ColorRepresentation
  /** fresh-stitch + wound glow (default Ectoplasm) */
  glowColor?: ColorRepresentation
  needle?: boolean
  position?: V3
  rotation?: V3
  ref?: Ref<FxHandle>
}

const stitchVertex = /* glsl */ `
attribute vec3 aCenter;
attribute vec3 aTangent;
attribute vec3 aSideV;
attribute vec3 aJit;
uniform float uProgress;
uniform float uCount;
uniform float uLen;
uniform float uThick;
uniform float uCalm;
uniform vec3 uNormal;
varying vec2 vXY;
varying float vFresh;
varying float vA;
varying float vAspect;
void main() {
  float W = 2.2;
  float lp = clamp((uProgress * (uCount + W) - aJit.z) / W, 0.0, 1.0);
  float grow = mix(smoothstep(0.0, 0.55, lp), 1.0, uCalm);
  float tug = lp > 0.55 ? sin((lp - 0.55) / 0.45 * 3.14159265) * (1.0 - uCalm) : 0.0;
  float ang = (mod(aJit.z, 2.0) < 0.5 ? 0.16 : -0.16) + aJit.x * 0.09;
  vec3 dx = normalize(aSideV * cos(ang) + aTangent * sin(ang));
  vec3 dy = normalize(cross(uNormal, dx));
  float len = uLen * (1.0 + aJit.y * 0.12) * (1.0 - 0.16 * tug);
  float on = step(0.0001, lp);
  vec3 p = aCenter + dx * (-0.5 + (position.x + 0.5) * grow) * len + dy * position.y * uThick * on
    + uNormal * (0.004 + 0.01 * tug);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vXY = vec2(position.x + 0.5, position.y * 2.0);
  vFresh = 1.0 - smoothstep(0.5, 1.0, lp);
  vA = mix(1.0, lp, uCalm) * on;
  vAspect = max(len * grow / uThick, 0.001);
}`

const stitchFragment = /* glsl */ `
uniform vec3 uThread;
uniform vec3 uGlow;
uniform float uIntensity;
varying vec2 vXY;
varying float vFresh;
varying float vA;
varying float vAspect;
void main() {
  // capsule ends, measured in thread widths
  float xt = vXY.x * vAspect;
  float e = min(xt, vAspect - xt);
  if (e < 0.5 && length(vec2(0.5 - e, vXY.y * 0.5)) > 0.5) discard;
  if (vA < 0.01) discard;
  float shade = sqrt(max(0.0, 1.0 - vXY.y * vXY.y));
  float twist = 0.8 + 0.2 * sin(xt * 2.6 + vXY.y * 2.2);
  vec3 col = uThread * (0.3 + 0.7 * shade) * twist + uGlow * vFresh * (0.5 + 0.5 * shade) * 2.4 * uIntensity;
  gl_FragColor = vec4(col, vA);
  ${GLSL_OUTPUT}
}`

const woundVertex = /* glsl */ `
attribute float aT;
attribute float aS;
varying float vT;
varying float vS;
void main() {
  vT = aT;
  vS = aS;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const woundFragment = /* glsl */ `
uniform vec3 uGlow;
uniform float uProgress;
uniform float uIntensity;
uniform float uTime;
uniform float uCalm;
varying float vT;
varying float vS;
void main() {
  float open = smoothstep(uProgress - 0.05, uProgress + 0.02, vT);
  float width = mix(70.0, 7.0, open);
  float core = exp(-vS * vS * width);
  float pulse = mix(0.85 + 0.15 * sin(uTime * 3.0 - vT * 20.0), 1.0, uCalm);
  float done = 1.0 - smoothstep(0.92, 1.0, uProgress) * 0.75;
  float b = core * mix(0.18, 1.0, open) * pulse * done;
  gl_FragColor = vec4(uGlow * b * 1.6 * uIntensity, 1.0);
  ${GLSL_OUTPUT}
}`

const X = new Vector3()
const Y = new Vector3()
const UP = new Vector3(0, 1, 0)

const NO_PATH: V3[] = []

export function StitchSeam({
  path: localPath,
  seamPath,
  frame = [2, 2],
  normal = [0, 0, 1],
  spacing = 0.12,
  stitchLength = 0.17,
  thickness = 0.02,
  smooth = true,
  progress,
  intensity,
  seed = 9,
  color = FX_COLORS.bone,
  glowColor = FX_COLORS.ecto,
  needle = true,
  position,
  rotation,
  ref,
}: StitchSeamProps) {
  const calm = useReducedMotion()
  const [nx, ny, nz] = normal
  const [fw, fh] = frame
  const seamKey = seamPath?.map((p) => `${p.x},${p.y}`).join(';')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seamKey stands in for the seamPath array identity
  const path = useMemo(() => localPath ?? (seamPath ? seamPathToLocal(seamPath, [fw, fh]) : NO_PATH), [localPath, seamKey, fw, fh])
  const pathKey = path.map((p) => p.join(',')).join(';')

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 1 },
      uCount: { value: 1 },
      uLen: { value: 0.17 },
      uThick: { value: 0.02 },
      uCalm: { value: 0 },
      uNormal: { value: new Vector3(0, 0, 1) },
      uThread: { value: new Color() },
      uGlow: { value: new Color() },
    }),
    [],
  )

  const built = useMemo(() => {
    const pts: V3[] =
      smooth && path.length > 2
        ? new CatmullRomCurve3(path.map((p) => new Vector3(p[0], p[1], p[2])), false, 'centripetal')
            .getSpacedPoints(Math.max(48, path.length * 20))
            .map((v) => [v.x, v.y, v.z] as V3)
        : path
    const layout = layoutStitches(pts, spacing, [nx, ny, nz])
    const n = layout.count

    // stitches
    const base = new PlaneGeometry(1, 1)
    const sg = new InstancedBufferGeometry()
    sg.index = base.index
    sg.setAttribute('position', base.getAttribute('position'))
    const rng = mulberry32(seed)
    const jit = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) jit.set([rng() * 2 - 1, rng() * 2 - 1, i], i * 3)
    sg.setAttribute('aCenter', new InstancedBufferAttribute(layout.centers, 3))
    sg.setAttribute('aTangent', new InstancedBufferAttribute(layout.tangents, 3))
    sg.setAttribute('aSideV', new InstancedBufferAttribute(layout.sides, 3))
    sg.setAttribute('aJit', new InstancedBufferAttribute(jit, 3))
    sg.instanceCount = n

    // wound ribbon along the resampled path
    const half = stitchLength * 0.3
    const total = pts.reduce((acc, p, i) => (i ? acc + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]) : 0), 0) || 1
    const wp: number[] = []
    const wt: number[] = []
    const ws: number[] = []
    const idx: number[] = []
    let acc = 0
    const nrm = new Vector3(nx, ny, nz).normalize()
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(pts.length - 1, i + 1)]
      if (i > 0) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
      const tan = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
      const side = new Vector3().crossVectors(nrm, tan).normalize().multiplyScalar(half)
      for (const s of [-1, 1]) {
        wp.push(pts[i][0] + side.x * s + nrm.x * 0.002, pts[i][1] + side.y * s + nrm.y * 0.002, pts[i][2] + side.z * s + nrm.z * 0.002)
        wt.push(acc / total)
        ws.push(s)
      }
      if (i < pts.length - 1) {
        const k = i * 2
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
      }
    }
    const wg = new BufferGeometry()
    wg.setAttribute('position', new BufferAttribute(new Float32Array(wp), 3))
    wg.setAttribute('aT', new BufferAttribute(new Float32Array(wt), 1))
    wg.setAttribute('aS', new BufferAttribute(new Float32Array(ws), 1))
    wg.setIndex(idx)
    return { layout, stitches: sg, wound: wg }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pathKey stands in for the path array identity
  }, [pathKey, smooth, spacing, stitchLength, nx, ny, nz, seed])

  const stitchMaterial = useMemo(
    () =>
      new ShaderMaterial({
        uniforms,
        vertexShader: stitchVertex,
        fragmentShader: stitchFragment,
        transparent: true,
        side: DoubleSide,
      }),
    [uniforms],
  )
  const woundMaterial = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uGlow: uniforms.uGlow, uProgress: uniforms.uProgress, uIntensity: uniforms.uIntensity, uTime: uniforms.uTime, uCalm: uniforms.uCalm },
        vertexShader: woundVertex,
        fragmentShader: woundFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
        side: DoubleSide,
      }),
    [uniforms],
  )
  const needleGeometry = useMemo(() => new ConeGeometry(0.012, 0.16, 8).translate(0, 0.08, 0), [])
  const needleMaterial = useMemo(() => new MeshBasicMaterial({ color: FX_COLORS.bone, toneMapped: false }), [])
  useEffect(
    () => () => {
      built.stitches.dispose()
      built.wound.dispose()
    },
    [built],
  )
  useEffect(
    () => () => {
      stitchMaterial.dispose()
      woundMaterial.dispose()
      needleGeometry.dispose()
      needleMaterial.dispose()
    },
    [stitchMaterial, woundMaterial, needleGeometry, needleMaterial],
  )

  useUniformProp(uniforms.uProgress, progress)
  useUniformProp(uniforms.uIntensity, intensity)
  useLayoutEffect(() => {
    uniforms.uCount.value = Math.max(1, built.layout.count)
    uniforms.uLen.value = stitchLength
    uniforms.uThick.value = thickness
    uniforms.uCalm.value = calm ? 1 : 0
    uniforms.uNormal.value.set(nx, ny, nz).normalize()
    uniforms.uThread.value.set(color)
    uniforms.uGlow.value.set(glowColor)
  }, [uniforms, built, stitchLength, thickness, calm, nx, ny, nz, color, glowColor])
  useImperativeHandle(ref, () => uniformHandle({ progress: uniforms.uProgress, intensity: uniforms.uIntensity }), [uniforms])

  const needleRef = useRef<Mesh>(null)
  const q = useMemo(() => new Quaternion(), [])
  useFrame(({ clock }) => {
    uniforms.uTime.value = calm ? CALM_TIME : clock.elapsedTime
    const m = needleRef.current
    if (!m) return
    const { count, centers, sides } = built.layout
    const p = uniforms.uProgress.value
    m.visible = !calm && count > 0 && p > 0.001 && p < 0.999
    if (!m.visible) return
    // the needle leads the stitch currently pulling through
    const f = Math.min(count - 1, Math.max(0, p * (count + 2.2) - 1.2))
    const i0 = Math.floor(f)
    const i1 = Math.min(count - 1, i0 + 1)
    const k = f - i0
    const swing = Math.sin(f * Math.PI * 2)
    X.set(
      centers[i0 * 3] + (centers[i1 * 3] - centers[i0 * 3]) * k,
      centers[i0 * 3 + 1] + (centers[i1 * 3 + 1] - centers[i0 * 3 + 1]) * k,
      centers[i0 * 3 + 2] + (centers[i1 * 3 + 2] - centers[i0 * 3 + 2]) * k,
    )
    Y.set(sides[i0 * 3], sides[i0 * 3 + 1], sides[i0 * 3 + 2])
    m.position.copy(X).addScaledVector(Y, swing * stitchLength * 0.55).addScaledVector(uniforms.uNormal.value, 0.03 + 0.05 * Math.abs(Math.cos(f * Math.PI)))
    // point the needle back into the surface, tilted across the seam
    Y.multiplyScalar(-swing * 0.6).addScaledVector(uniforms.uNormal.value, -1).normalize()
    m.quaternion.copy(q.setFromUnitVectors(UP, Y))
  })

  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={built.wound} material={woundMaterial} frustumCulled={false} renderOrder={1} />
      <mesh geometry={built.stitches} material={stitchMaterial} frustumCulled={false} renderOrder={2} />
      {needle && <mesh ref={needleRef} geometry={needleGeometry} material={needleMaterial} visible={false} />}
    </group>
  )
}
