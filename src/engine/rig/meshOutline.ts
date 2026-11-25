/**
 * Product Autopsy (docs/_handoff/FEATURE-PROPOSALS.md N9): a pure, draw-ready description of the REAL rig mesh.
 *
 * `meshOutline` reads the triangulated mesh the creature renderer deforms (src/engine/rig/mesh.ts) and returns its
 * wireframe in normalised cutout coordinates (0..1 of the cutout image, origin top-left, y down), so a 2D overlay can
 * draw it on top of the cutout without a second renderer. Nothing is simplified or invented: every vertex is a rig
 * vertex, every triangle is a rig triangle, every edge belongs to at least one rig triangle.
 *
 * Note: the rig grid has one padding ring of cells plus dilation (room for the rim glow), so a few vertices can sit
 * slightly outside 0..1. They are returned as-is (not clamped) because clamping would misdraw the real mesh.
 */
import { buildRigMesh, type AlphaMask, type RigMesh, type RigMeshOptions } from './mesh'

/**
 * The build settings CreatureView uses (src/engine/creature/CreatureView.ts constructor + source.ts extractAlphaMask).
 * When the screen has no live `CreatureView.rig`, rebuilding with the matching preset reproduces the same mesh.
 * Kept in sync by hand until CreatureView imports this constant (request to the CREATURE owner).
 */
export const CREATURE_RIG_PRESETS = Object.freeze({
  high: Object.freeze({ maskMaxDim: 256, targetCells: 240, dilate: 1 }),
  low: Object.freeze({ maskMaxDim: 160, targetCells: 120, dilate: 1 }),
})
export type RigQuality = keyof typeof CREATURE_RIG_PRESETS

export interface MeshOutline {
  /** cutout aspect (w / h) the mesh was built for */
  aspect: number
  vertexCount: number
  triangleCount: number
  /** vertex positions, xy interleaved, normalised cutout coords (y down). Same order as the rig vertices. */
  points: Float32Array
  /** triangle vertex indices, 3 per triangle, copied from the rig (same order) */
  triangles: Uint32Array
  /** unique undirected edges, 2 indices per edge (lower index first), sorted */
  edges: Uint32Array
  edgeCount: number
  /** edges used by exactly one triangle: the mesh silhouette. 2 indices per edge, sorted. */
  boundaryEdges: Uint32Array
  boundaryEdgeCount: number
  /** bounds of `points` (normalised, y down) */
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  /** true when the rig fell back to a full rectangle because the mask had no opaque pixel */
  emptyMask: boolean
}

/** Anything that carries a rig mesh (a CreatureView has `readonly rig: RigMesh`). */
export interface HasRig {
  rig: RigMesh
}

const isRigMesh = (v: RigMesh | HasRig): v is RigMesh => 'indices' in v && 'rest' in v

/**
 * Wireframe of the rig mesh. Accepts the mesh itself or anything with a `rig` field (a live CreatureView), so the
 * screen can pass exactly the mesh that is being rendered. Pure and deterministic.
 */
export function meshOutline(source: RigMesh | HasRig): MeshOutline {
  const mesh = isRigMesh(source) ? source : source.rig
  const { aspect, vertexCount, triangleCount, rest, indices } = mesh

  const points = new Float32Array(vertexCount * 2)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < vertexCount; i++) {
    // rig space -> normalised cutout coords: nx = x / aspect + 0.5, ny = 1 - y (mesh.ts header)
    const nx = (rest[i * 2] as number) / aspect + 0.5
    const ny = 1 - (rest[i * 2 + 1] as number)
    points[i * 2] = nx
    points[i * 2 + 1] = ny
    if (nx < minX) minX = nx
    if (nx > maxX) maxX = nx
    if (ny < minY) minY = ny
    if (ny > maxY) maxY = ny
  }

  const triangles = Uint32Array.from(indices.subarray(0, triangleCount * 3))

  // count triangle uses per undirected edge; key = lo * vertexCount + hi (vertexCount² fits a double exactly)
  const uses = new Map<number, number>()
  for (let t = 0; t < triangleCount; t++) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t * 3 + k] as number
      const b = triangles[t * 3 + ((k + 1) % 3)] as number
      const key = a < b ? a * vertexCount + b : b * vertexCount + a
      uses.set(key, (uses.get(key) ?? 0) + 1)
    }
  }
  const keys = [...uses.keys()].sort((p, q) => p - q)
  const edges = new Uint32Array(keys.length * 2)
  const boundaryKeys: number[] = []
  keys.forEach((key, i) => {
    edges[i * 2] = Math.floor(key / vertexCount)
    edges[i * 2 + 1] = key % vertexCount
    if (uses.get(key) === 1) boundaryKeys.push(key)
  })
  const boundaryEdges = new Uint32Array(boundaryKeys.length * 2)
  boundaryKeys.forEach((key, i) => {
    boundaryEdges[i * 2] = Math.floor(key / vertexCount)
    boundaryEdges[i * 2 + 1] = key % vertexCount
  })

  return {
    aspect,
    vertexCount,
    triangleCount,
    points,
    triangles,
    edges,
    edgeCount: keys.length,
    boundaryEdges,
    boundaryEdgeCount: boundaryKeys.length,
    bounds: vertexCount ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    emptyMask: mesh.emptyMask,
  }
}

/**
 * Rebuild the creature's rig mesh from its alpha mask with the same settings CreatureView uses, then outline it.
 * `mask` should be the cutout alpha downscaled to `CREATURE_RIG_PRESETS[quality].maskMaxDim` (what
 * extractAlphaMask(image, maskMaxDim) returns); `aspect` is cutoutSize.w / cutoutSize.h.
 */
export function rigMeshForCreature(mask: AlphaMask, aspect: number, quality: RigQuality = 'high'): RigMesh {
  const p = CREATURE_RIG_PRESETS[quality]
  const opts: RigMeshOptions = { targetCells: p.targetCells, dilate: p.dilate }
  return buildRigMesh(mask, aspect, opts)
}
