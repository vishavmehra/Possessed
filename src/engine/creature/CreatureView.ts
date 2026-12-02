/**
 * CreatureView — framework-agnostic THREE.Group rendering one living creature from a product cutout.
 * Used by the R3F stage, the offscreen frame renderer (reels, calling cards, thumbnails) and AR.
 *
 * Local units: the opaque content is 1 unit tall, feet (pinned base centre) at the origin, facing +z.
 * Stateless renderer: setPose(pose) fully determines the picture (time-driven contract, contracts.ts).
 */
import * as THREE from 'three'
import type { CreatureAppearance, EyeStyle, FaceAnchor, MouthStyle } from '@shared/schemas'
import type { CreaturePose } from '../contracts'
import type { RigPose } from '../rig/animator'
import {
  EYE_STYLE_SPECS,
  FACE_GEOMETRY,
  FACE_QUAD_HALF,
  MOUTH_STYLE_SPECS,
  faceFromPose,
  layoutFace,
  maskGridFromAlpha,
  type FaceLayout,
  type FaceState,
  type MaskGrid,
} from '../rig/face'
import { buildRigMesh, deform, deformEnvelope, deformPoints, sanitizeDeform, type AlphaMask, type DeformParams, type RigMesh } from '../rig/mesh'
import { AccessoryLayer } from './accessoryLayer'
import { probeFromMask, type AccessoryKind } from './accessories'
import { createBodyMaterial } from './bodyMaterial'
import { createFaceMaterial } from './faceMaterial'
import { TOKENS, auraFromAccent, color, irisFromAccent } from './palette'
import { createCutoutTexture, extractAlphaMask, sourceSize, type CreatureImageSource } from './source'

/** Any CreaturePose; the animator's extra channels are optional. */
export type PoseLike = CreaturePose & Partial<Pick<RigPose, 'face' | 'wobble' | 'wobblePhase' | 'hop' | 'turn' | 'cursedLevel'>>

export interface CreatureViewOptions {
  image: CreatureImageSource
  faceAnchor: FaceAnchor
  appearance?: Partial<CreatureAppearance>
  /** precomputed alpha mask (else extracted from the image, cached per image) */
  mask?: AlphaMask | null
  quality?: 'high' | 'low'
  /** ground contact shadow (default true) */
  shadow?: boolean
}

export interface FrameBox {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** max body yaw in radians for |turn| = 1 */
export const MAX_TURN_RAD = 0.2

const shadowVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const shadowFrag = /* glsl */ `
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float d = length(vUv * 2.0 - 1.0);
  float a = pow(1.0 - smoothstep(0.0, 1.0, d), 1.6) * uOpacity;
  gl_FragColor = linearToOutputTexel(vec4(uColor * a, a));
}
`

export class CreatureView extends THREE.Group {
  readonly rig: RigMesh
  readonly grid: MaskGrid
  readonly aspect: number
  /** content size in local units (height 1) */
  readonly size: { width: number; height: number }
  layout: FaceLayout
  private readonly inner = new THREE.Group()
  private readonly texture: THREE.Texture
  private readonly bodyGeo = new THREE.BufferGeometry()
  private readonly bodyMat: ReturnType<typeof createBodyMaterial>
  private readonly faceGeo = new THREE.BufferGeometry()
  private readonly faceMat: ReturnType<typeof createFaceMaterial>
  private readonly shadowMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null
  private readonly deformed: Float32Array
  private readonly faceN: number
  private faceRest: Float32Array
  private faceDeformed: Float32Array
  private eyeStyle: EyeStyle = 'round'
  private mouthStyle: MouthStyle = 'classic'
  private readonly mask: AlphaMask
  readonly body: THREE.Mesh
  readonly face: THREE.Mesh
  private readonly accessories: AccessoryLayer
  private disposed = false

  constructor(opts: CreatureViewOptions) {
    super()
    this.name = 'CreatureView'
    const { w, h } = sourceSize(opts.image)
    if (!(w > 0 && h > 0)) throw new Error('CreatureView: image has no size')
    this.aspect = w / h
    const quality = opts.quality ?? 'high'
    this.mask = opts.mask ?? extractAlphaMask(opts.image, quality === 'high' ? 256 : 160)
    this.rig = buildRigMesh(this.mask, this.aspect, { targetCells: quality === 'high' ? 240 : 120, dilate: 1 })
    this.grid = maskGridFromAlpha(this.mask, { maxDim: 96 })
    this.layout = layoutFace(opts.faceAnchor, this.aspect, this.grid)
    this.size = { width: this.rig.width / this.rig.height, height: 1 }
    this.deformed = new Float32Array(this.rig.rest.length)

    // ── body ──
    this.texture = createCutoutTexture(opts.image, quality === 'high' ? 4 : 1)
    const n = this.rig.vertexCount
    const pos = new Float32Array(n * 3)
    const aH = new Float32Array(n)
    for (let i = 0; i < n; i++) aH[i] = ((this.rig.rest[i * 2 + 1] as number) - this.rig.pivot.y) / this.rig.height
    this.bodyGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
    this.bodyGeo.setAttribute('uv', new THREE.BufferAttribute(this.rig.uv, 2))
    this.bodyGeo.setAttribute('aH', new THREE.BufferAttribute(aH, 1))
    this.bodyGeo.setIndex(new THREE.BufferAttribute(this.rig.indices, 1))
    this.bodyMat = createBodyMaterial(this.texture, this.aspect)
    this.body = new THREE.Mesh(this.bodyGeo, this.bodyMat)
    this.body.frustumCulled = false
    this.body.renderOrder = 1
    this.body.name = 'creature-body'

    // ── face ──
    this.faceN = quality === 'high' ? 12 : 8
    const fv = (this.faceN + 1) * (this.faceN + 1)
    const aF = new Float32Array(fv * 2)
    for (let j = 0; j <= this.faceN; j++)
      for (let i = 0; i <= this.faceN; i++) {
        const k = j * (this.faceN + 1) + i
        aF[k * 2] = -FACE_QUAD_HALF + (2 * FACE_QUAD_HALF * i) / this.faceN
        aF[k * 2 + 1] = -FACE_QUAD_HALF + (2 * FACE_QUAD_HALF * j) / this.faceN
      }
    const fidx: number[] = []
    for (let j = 0; j < this.faceN; j++)
      for (let i = 0; i < this.faceN; i++) {
        const a = j * (this.faceN + 1) + i
        const b = a + 1
        const c = a + this.faceN + 1
        const d = c + 1
        fidx.push(a, b, d, a, d, c)
      }
    this.faceGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fv * 3), 3).setUsage(THREE.DynamicDrawUsage))
    this.faceGeo.setAttribute('aF', new THREE.BufferAttribute(aF, 2))
    this.faceGeo.setIndex(fidx)
    this.faceRest = new Float32Array(fv * 2)
    this.faceDeformed = new Float32Array(fv * 2)
    this.faceMat = createFaceMaterial()
    this.face = new THREE.Mesh(this.faceGeo, this.faceMat)
    this.face.frustumCulled = false
    this.face.renderOrder = 2
    this.face.position.z = 0.002
    this.face.name = 'creature-face'
    this.updateFaceRest()

    // ── accessories: crown / horns / sunglasses / monocle, deformed with the body (accessoryLayer.ts) ──
    this.accessories = new AccessoryLayer(this.rig, probeFromMask(this.mask, this.aspect), this.layout)

    this.inner.add(this.body, this.face, this.accessories.group)
    this.add(this.inner)

    // ── contact shadow ──
    if (opts.shadow !== false) {
      const sm = new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0.5 }, uColor: { value: color(TOKENS.void) } },
        vertexShader: shadowVert,
        fragmentShader: shadowFrag,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
      })
      sm.toneMapped = false
      this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sm)
      this.shadowMesh.position.set(0, 0.0, -0.01)
      this.shadowMesh.renderOrder = 0
      this.shadowMesh.frustumCulled = false
      this.shadowMesh.name = 'creature-shadow'
      this.add(this.shadowMesh)
    } else this.shadowMesh = null

    // bounding sphere for raycasts (covers every deformation)
    const box = this.frameBox(0)
    const r = Math.hypot(box.maxX - box.minX, box.maxY - box.minY) / 2
    this.bodyGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, 0), r)
    this.faceGeo.boundingSphere = this.bodyGeo.boundingSphere.clone()

    this.setAppearance(opts.appearance ?? {})
    this.setPose(restPose())
  }

  /** Re-place the face (e.g. the user drags the anchor in Possess). Returns the effective layout. */
  setFaceAnchor(anchor: FaceAnchor): FaceLayout {
    this.layout = layoutFace(anchor, this.aspect, this.grid)
    this.updateFaceRest()
    this.accessories.setLayout(this.layout)
    return this.layout
  }

  setAppearance(a: Partial<CreatureAppearance>): void {
    if (a.eyeStyle && EYE_STYLE_SPECS[a.eyeStyle]) this.eyeStyle = a.eyeStyle
    if (a.mouthStyle && MOUTH_STYLE_SPECS[a.mouthStyle]) this.mouthStyle = a.mouthStyle
    if (a.accessories !== undefined) this.accessories.setKinds(a.accessories)
    const u = this.faceMat.uniforms
    u.uEyeStyle.value = EYE_STYLE_SPECS[this.eyeStyle].id
    u.uMouthStyle.value = MOUTH_STYLE_SPECS[this.mouthStyle].id
    if (a.accent) {
      u.uIrisColor.value.copy(irisFromAccent(a.accent))
      this.bodyMat.uniforms.uGlow.value.copy(auraFromAccent(a.accent))
    }
  }

  get styles(): { eyeStyle: EyeStyle; mouthStyle: MouthStyle } {
    return { eyeStyle: this.eyeStyle, mouthStyle: this.mouthStyle }
  }

  /** The accessories actually drawn (persisted ids that we have art for, canonical order). */
  get accessoryKinds(): readonly AccessoryKind[] {
    return this.accessories.worn
  }

  /** Apply a pose. Pure function of the pose: the same pose always renders the same picture. */
  setPose(pose: PoseLike): void {
    if (this.disposed) return
    const params: DeformParams = sanitizeDeform({
      breath: pose.breath,
      squash: pose.squash,
      lean: pose.lean,
      wobble: pose.wobble ?? 0,
      wobblePhase: pose.wobblePhase ?? 0,
    })
    const rig = this.rig
    const inv = 1 / rig.height
    const px = rig.pivot.x
    const py = rig.pivot.y

    deform(rig, params, this.deformed)
    const bp = this.bodyGeo.attributes.position as THREE.BufferAttribute
    const barr = bp.array as Float32Array
    for (let i = 0; i < rig.vertexCount; i++) {
      barr[i * 3] = ((this.deformed[i * 2] as number) - px) * inv
      barr[i * 3 + 1] = ((this.deformed[i * 2 + 1] as number) - py) * inv
    }
    bp.needsUpdate = true

    deformPoints(rig, params, this.faceRest, this.faceDeformed)
    const fp = this.faceGeo.attributes.position as THREE.BufferAttribute
    const farr = fp.array as Float32Array
    const fn = this.faceRest.length >> 1
    for (let i = 0; i < fn; i++) {
      farr[i * 3] = ((this.faceDeformed[i * 2] as number) - px) * inv
      farr[i * 3 + 1] = ((this.faceDeformed[i * 2 + 1] as number) - py) * inv
    }
    fp.needsUpdate = true

    const awake = clamp01(pose.awake)
    const cursed = clamp01(pose.cursedLevel ?? (pose.cursed ? 1 : 0))
    const face = pose.face ?? faceFromPose(pose, this.eyeStyle, this.mouthStyle)
    this.applyFace(face, pose.tMs, awake, cursed)
    this.accessories.update(params, { lean: params.lean, wobble: params.wobble, breath: params.breath, mouthOpen: pose.mouthOpen }, face, pose.tMs, awake, cursed)

    const b = this.bodyMat.uniforms
    b.uAwake.value = awake
    b.uCursed.value = cursed
    // a faint ectoplasm aura that breathes with the creature (never a halo)
    b.uGlowAmt.value = awake * (0.08 + 0.05 * clamp01(pose.breath))

    const hop = Math.max(0, Math.min(0.2, pose.hop ?? 0))
    this.inner.position.y = hop
    this.inner.rotation.y = clampN(pose.turn ?? 0) * MAX_TURN_RAD

    if (this.shadowMesh) {
      const squashWide = 1 + 0.12 * Math.max(0, -clampN(pose.squash))
      const lift = 1 - Math.min(0.6, hop * 4)
      this.shadowMesh.scale.set(this.size.width * 1.08 * squashWide * (0.75 + 0.25 * lift), 0.11 * (0.8 + 0.2 * lift), 1)
      this.shadowMesh.material.uniforms.uOpacity!.value = 0.5 * lift * (0.6 + 0.4 * awake)
    }
  }

  private applyFace(f: FaceState, tMs: number, awake: number, cursed: number): void {
    const u = this.faceMat.uniforms
    const G = FACE_GEOMETRY
    const es = EYE_STYLE_SPECS[this.eyeStyle]
    u.uTime.value = (Number.isFinite(tMs) ? tMs : 0) / 1000
    u.uAwake.value = awake
    u.uCursed.value = cursed
    const button = this.eyeStyle === 'button'
    const eyes = [u.uEyeL.value, u.uEyeR.value]
    const lids = [u.uLidL.value, u.uLidR.value]
    for (let i = 0; i < 2; i++) {
      const e = f.eyes[i]!
      const x = i === 0 ? -G.eye.x : G.eye.x
      eyes[i]!.set(x, G.eye.y, G.eye.rx * es.sx * e.scale, G.eye.ry * es.sy * e.scale)
      if (button) lids[i]!.set(e.open * (1 - 0.5 * e.upper), 0, 0, 0)
      else lids[i]!.set(e.open * (1 - e.upper), e.open * (1 - 0.85 * e.lower), e.tilt, e.lower * e.open)
    }
    // creature-space gaze (y down) → f-space (y up), undoing the face rotation
    const gx0 = f.gaze.x
    const gy0 = -f.gaze.y
    const r = -this.layout.rotation
    const gx = gx0 * Math.cos(r) - gy0 * Math.sin(r)
    const gy = gx0 * Math.sin(r) + gy0 * Math.cos(r)
    u.uIris.value.set(gx, gy, es.iris, es.pupil * f.pupil)
    const brows = [u.uBrowL.value, u.uBrowR.value]
    for (let i = 0; i < 2; i++) {
      const bw = f.brows[i]!
      const side = i === 0 ? -1 : 1
      brows[i]!.set(side * G.eye.x, G.brow.y + bw.raise * G.brow.raiseStep, bw.angle * 0.5 * side, bw.curve)
    }
    const m = f.mouth
    u.uMouthA.value.set(0, G.mouth.y, G.mouth.halfWidth * m.width, G.mouth.maxOpen * m.open)
    u.uMouthB.value.set(m.smile, m.round, m.teeth, m.tongue)
    u.uMouthAsym.value = m.asym
  }

  private updateFaceRest(): void {
    const L = this.layout
    const cs = Math.cos(L.rotation)
    const sn = Math.sin(L.rotation)
    const aF = (this.faceGeo.attributes.aF as THREE.BufferAttribute).array as Float32Array
    const n = aF.length >> 1
    if (this.faceRest.length !== n * 2) {
      this.faceRest = new Float32Array(n * 2)
      this.faceDeformed = new Float32Array(n * 2)
    }
    for (let i = 0; i < n; i++) {
      const fx = aF[i * 2] as number
      const fy = aF[i * 2 + 1] as number
      this.faceRest[i * 2] = L.cx + (fx * cs - fy * sn) * L.size
      this.faceRest[i * 2 + 1] = L.cy + (fx * sn + fy * cs) * L.size
    }
  }

  /** Face centre in creature-local units (gaze projection, accessories, speech bubbles). */
  faceCenter(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set((this.layout.cx - this.rig.pivot.x) / this.rig.height, (this.layout.cy - this.rig.pivot.y) / this.rig.height, 0.002)
  }

  /** Face width in creature-local units. */
  get faceSize(): number {
    return this.layout.size / this.rig.height
  }

  /** Is the cutout opaque at this uv (image space, y down)? Used to ignore pokes on transparent padding. */
  opaqueAtUv(u: number, v: number, threshold = 60): boolean {
    const { width, height, alpha } = this.mask
    const x = Math.floor(u * width)
    const y = Math.floor(v * height)
    if (x < 0 || y < 0 || x >= width || y >= height) return false
    return (alpha[y * width + x] as number) >= threshold
  }

  /** Conservative local-space box containing the creature under any pose (+ margin), for camera framing. */
  frameBox(margin = 0.05): FrameBox {
    const env = deformEnvelope(this.rig)
    const inv = 1 / this.rig.height
    const px = this.rig.pivot.x
    const py = this.rig.pivot.y
    const box: FrameBox = {
      minX: (env.minX - px) * inv - margin,
      maxX: (env.maxX - px) * inv + margin,
      minY: Math.min(-0.06, (env.minY - py) * inv) - margin,
      maxY: (env.maxY - py) * inv + 0.12 + margin,
    }
    // a crown or a pair of horns reaches above the product: the frame grows with them (never cut off)
    const acc = this.accessories.bounds()
    if (acc) {
      box.minX = Math.min(box.minX, (acc.minX - px) * inv - margin)
      box.maxX = Math.max(box.maxX, (acc.maxX - px) * inv + margin)
      box.minY = Math.min(box.minY, (acc.minY - py) * inv - margin)
      box.maxY = Math.max(box.maxY, (acc.maxY - py) * inv + margin)
    }
    return box
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.bodyGeo.dispose()
    this.bodyMat.dispose()
    this.faceGeo.dispose()
    this.faceMat.dispose()
    this.accessories.dispose()
    this.texture.dispose()
    if (this.shadowMesh) {
      this.shadowMesh.geometry.dispose()
      this.shadowMesh.material.dispose()
    }
    this.removeFromParent()
  }
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)
const clampN = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0)

/** A neutral awake pose (useful for static renders). */
export function restPose(tMs = 0): CreaturePose {
  return {
    tMs,
    emotion: 'idle',
    viseme: 'rest',
    mouthOpen: 0,
    lookAt: { x: 0, y: 0 },
    blink: 0,
    squash: 0,
    lean: 0,
    breath: 0.4,
    awake: 1,
    cursed: false,
  }
}
