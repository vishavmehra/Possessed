/**
 * AccessoryLayer: the WebGL side of creature accessories. Each part is a small sprite mesh whose vertices are
 * placed from the pure anchoring maths (accessories.ts) and then pushed through the SAME body deformation as the face
 * grid (rig/mesh.ts deformPoints), so a crown rides the squash and stretch, the sunglasses breathe with the chest and
 * the chain swings with the lean. Stateless: update() is a pure function of the pose, like the rest of CreatureView.
 */
import * as THREE from 'three'
import type { FaceLayout, FaceState } from '../rig/face'
import { deformPoint, deformPoints, type Box, type DeformParams, type RigMesh } from '../rig/mesh'
import {
  SPRITE_RECTS,
  motionInput,
  normalizeAccessories,
  partMotion,
  partPoint,
  placeAccessories,
  placementsBounds,
  resolvePart,
  type AccessoryKind,
  type PartPlacement,
  type SilhouetteProbe,
} from './accessories'
import { getSpriteCanvas } from './accessorySprites'

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// Both looks live in one texture (living left half, cursed right half): the curse level cross-fades them.
const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform float uCursed;
uniform float uAwake;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 u = vec2(vUv.x * 0.5, vUv.y);
  vec4 t = mix(texture2D(uMap, u), texture2D(uMap, u + vec2(0.5, 0.0)), uCursed);
  // asleep: desaturate and dim, exactly like the body (the soul is out)
  float sleep = 1.0 - uAwake;
  float lum = dot(t.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 rgb = mix(t.rgb, vec3(lum) * 0.78, sleep * 0.4) * (1.0 - 0.18 * sleep);
  // a slow ember pulse on the cursed look
  rgb *= 1.0 + uCursed * 0.09 * sin(uTime * 2.6);
  gl_FragColor = linearToOutputTexel(vec4(rgb, t.a));
}
`

interface PartMesh {
  placement: PartPlacement
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  texture: THREE.Texture
  /** sprite-local (x, y) of every vertex, interleaved */
  local: Float32Array
  rest: Float32Array
  deformed: Float32Array
}

const Z_BASE = 0.004
const Z_STEP = 0.0008
const RENDER_ORDER = 3

function buildGrid(part: PartPlacement['part']) {
  const r = SPRITE_RECTS[part]
  const n = (r.nx + 1) * (r.ny + 1)
  const local = new Float32Array(n * 2)
  const uv = new Float32Array(n * 2)
  for (let j = 0; j <= r.ny; j++)
    for (let i = 0; i <= r.nx; i++) {
      const k = j * (r.nx + 1) + i
      const fx = i / r.nx
      const fy = j / r.ny
      local[k * 2] = r.x0 + (r.x1 - r.x0) * fx
      local[k * 2 + 1] = r.y0 + (r.y1 - r.y0) * fy
      uv[k * 2] = fx
      uv[k * 2 + 1] = 1 - fy // canvas rows run top-down (flipY = false)
    }
  const idx: number[] = []
  for (let j = 0; j < r.ny; j++)
    for (let i = 0; i < r.nx; i++) {
      const a = j * (r.nx + 1) + i
      const b = a + 1
      const c = a + r.nx + 1
      const d = c + 1
      idx.push(a, b, d, a, d, c)
    }
  return { local, uv, idx, n }
}

function makeTexture(part: PartPlacement['part']): THREE.Texture {
  const tex = new THREE.Texture(getSpriteCanvas(part) as unknown as TexImageSource)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = false
  tex.premultiplyAlpha = true
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

export class AccessoryLayer {
  readonly group = new THREE.Group()
  private kinds: AccessoryKind[] = []
  private placements: PartPlacement[] = []
  private parts: PartMesh[] = []
  private layout: FaceLayout
  private readonly pivot: { x: number; y: number }
  private readonly inv: number

  constructor(
    private readonly rig: RigMesh,
    private readonly probe: SilhouetteProbe,
    layout: FaceLayout,
  ) {
    this.layout = layout
    this.pivot = rig.pivot
    this.inv = 1 / rig.height
    this.group.name = 'creature-accessories'
  }

  /** The kinds currently worn (canonical order). */
  get worn(): readonly AccessoryKind[] {
    return this.kinds
  }

  /** Set the accessories from the persisted ids. Returns true when the set changed. */
  setKinds(ids: readonly unknown[] | null | undefined): boolean {
    const next = normalizeAccessories(ids)
    if (next.length === this.kinds.length && next.every((k, i) => k === this.kinds[i])) return false
    this.kinds = next
    this.rebuild()
    return true
  }

  /** The face moved (anchor dragged): re-anchor every part, keeping the meshes and textures. */
  setLayout(layout: FaceLayout): void {
    this.layout = layout
    if (this.parts.length === 0) return
    this.placements = placeAccessories(this.kinds, layout, this.probe)
    this.placements.forEach((placement, i) => {
      const part = this.parts[i]
      if (part) part.placement = placement
    })
  }

  private clearParts(): void {
    for (const p of this.parts) {
      p.mesh.geometry.dispose()
      p.mesh.material.dispose()
      p.texture.dispose()
      this.group.remove(p.mesh)
    }
    this.parts = []
  }

  private rebuild(): void {
    this.clearParts()
    this.placements = this.kinds.length ? placeAccessories(this.kinds, this.layout, this.probe) : []
    this.placements.forEach((placement, order) => {
      const { local, uv, idx, n } = buildGrid(placement.part)
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      geo.setIndex(idx)
      const texture = makeTexture(placement.part)
      const mat = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: texture }, uCursed: { value: 0 }, uAwake: { value: 1 }, uTime: { value: 0 } },
        vertexShader,
        fragmentShader,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      mat.toneMapped = false
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      mesh.raycast = () => {} // pokes hit the body; a dynamic mesh must not cache a stale bounding sphere
      mesh.renderOrder = RENDER_ORDER + order
      mesh.position.z = Z_BASE + Z_STEP * order
      mesh.name = `accessory-${placement.part}`
      this.group.add(mesh)
      this.parts.push({ placement, mesh, texture, local, rest: new Float32Array(n * 2), deformed: new Float32Array(n * 2) })
    })
  }

  /** Re-pose every part for this frame. `face` is the same FaceState the shader draws, so brows and gear agree. */
  update(params: DeformParams, pose: { lean?: number; wobble?: number; breath?: number; mouthOpen?: number }, face: FaceState | null, tMs: number, awake: number, cursed: number): void {
    if (this.parts.length === 0) return
    const mi = motionInput(pose, face)
    const t = Number.isFinite(tMs) ? tMs / 1000 : 0
    for (const p of this.parts) {
      const r = resolvePart(p.placement, this.layout, partMotion(p.placement.part, mi))
      const n = p.rest.length >> 1
      for (let i = 0; i < n; i++) {
        const q = partPoint(r, p.local[i * 2] as number, p.local[i * 2 + 1] as number)
        p.rest[i * 2] = q.x
        p.rest[i * 2 + 1] = q.y
      }
      deformPoints(this.rig, params, p.rest, p.deformed)
      const attr = p.mesh.geometry.attributes.position as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      for (let i = 0; i < n; i++) {
        arr[i * 3] = ((p.deformed[i * 2] as number) - this.pivot.x) * this.inv
        arr[i * 3 + 1] = ((p.deformed[i * 2 + 1] as number) - this.pivot.y) * this.inv
      }
      attr.needsUpdate = true
      const u = p.mesh.material.uniforms
      u.uCursed!.value = cursed
      u.uAwake!.value = awake
      u.uTime!.value = t
    }
  }

  /**
   * Conservative rig-space box containing every part under any body deformation and any secondary motion (camera
   * framing: a crown must never be cut off by the frame). null when nothing is worn.
   */
  bounds(): Box | null {
    const rest = placementsBounds(this.placements)
    if (!rest) return null
    const m = 0.12 * this.layout.size // secondary motion margin
    const corners: [number, number][] = [
      [rest.minX - m, rest.minY - m],
      [rest.maxX + m, rest.minY - m],
      [rest.maxX + m, rest.maxY + m],
      [rest.minX - m, rest.maxY + m],
    ]
    const extremes: Partial<DeformParams>[] = [{}, { squash: 1, breath: 1 }, { squash: -1 }, { lean: 1, wobble: 1 }, { lean: -1, wobble: -1 }]
    const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    const out = { x: 0, y: 0 }
    for (const params of extremes)
      for (const [x, y] of corners) {
        deformPoint(this.rig, params, x, y, out)
        box.minX = Math.min(box.minX, out.x)
        box.maxX = Math.max(box.maxX, out.x)
        box.minY = Math.min(box.minY, out.y)
        box.maxY = Math.max(box.maxY, out.y)
      }
    return box
  }

  dispose(): void {
    this.clearParts()
    this.group.removeFromParent()
  }
}

