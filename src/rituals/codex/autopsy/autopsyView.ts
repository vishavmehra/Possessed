/**
 * Product Autopsy, view model for the Codex detail (docs/_handoff/feature-product-autopsy.md).
 * Pure: turns the engine's AutopsyModel into scrub stops, labels, SVG geometry and a text equivalent.
 * Nothing here invents data: every shape is computed from a layer the engine marked `available`.
 */
import type { FaceAnchor, NormPoint } from '@shared/schemas'
import type { AutopsyLayer, AutopsyLayerId, AutopsyModel, AutopsyProvenance, MeshOutline } from '@/engine/autopsy'

/** Peel order: the living creature first, the original photo last (the reverse of the Summon pipeline). */
export const PEEL_ORDER: readonly AutopsyLayerId[] = ['creature', 'anchor', 'wireframe', 'polygon', 'mask', 'photo']

export const LAYER_LABEL: Record<AutopsyLayerId, string> = {
  creature: 'Living creature',
  anchor: 'Face anchor',
  wireframe: 'Mesh wireframe',
  polygon: 'Traced outline',
  mask: 'Mask',
  photo: 'Original photo',
}

/** Short stop label for the scrub ruler (mono, uppercase in CSS). */
export const STOP_LABEL: Record<AutopsyLayerId, string> = {
  creature: 'Alive',
  anchor: 'Anchor',
  wireframe: 'Mesh',
  polygon: 'Outline',
  mask: 'Mask',
  photo: 'Photo',
}

export const PROVENANCE_LABEL: Record<AutopsyProvenance, string> = {
  stored: 'stored record',
  live: 'rendered rig',
  pipeline: 'this Summon run',
  derived: 'derived',
}

export type AvailableLayer = Extract<AutopsyLayer, { status: 'available' }>

const isAvailable = (l: AutopsyLayer): l is AvailableLayer => l.status === 'available'

/** All six layers in peel order (missing ones included so the ruler can show them disabled). */
export function peelLayers(model: AutopsyModel): AutopsyLayer[] {
  return PEEL_ORDER.map((id) => model.layers.find((l) => l.id === id)).filter((l): l is AutopsyLayer => !!l)
}

/** The scrub stops: available layers only, in peel order. Index 0 = living creature when it is available. */
export function scrubStops(model: AutopsyModel): AvailableLayer[] {
  return peelLayers(model).filter(isAvailable)
}

export interface RulerStop {
  id: AutopsyLayerId
  /** short stop label (STOP_LABEL) */
  label: string
  /** slider index when the layer is available, null when it is missing */
  index: number | null
  /** why the layer is missing (null when available) */
  reason: string | null
}

/** The ruler under the scrub: every layer in peel order, missing ones included with their reason (never drawn). */
export function scrubRuler(model: AutopsyModel): RulerStop[] {
  let next = 0
  return peelLayers(model).map((l) =>
    l.status === 'available' ? { id: l.id, label: STOP_LABEL[l.id], index: next++, reason: null } : { id: l.id, label: STOP_LABEL[l.id], index: null, reason: l.reason },
  )
}

/** Slider index (0..n-1) to the engine's scrub position, so the ruler and `layerAtScrub` agree. */
export const scrubT = (index: number, stops: number): number => (stops <= 1 ? 0 : Math.min(1, Math.max(0, (index + 0.5) / stops)))

/** Clamp any slider value to a valid stop index. */
export const clampStop = (index: number, stops: number): number =>
  stops <= 0 ? 0 : Math.min(stops - 1, Math.max(0, Number.isFinite(index) ? Math.round(index) : 0))

/** "Derived from the alpha channel of the stored cutout" style line for the specimen label under the stage. */
export function sourceLine(layer: AvailableLayer): string {
  const p = PROVENANCE_LABEL[layer.provenance]
  return `${p.charAt(0).toUpperCase()}${p.slice(1)}: ${layer.source}`
}

/** aria-valuetext for the scrub thumb: layer + provenance. */
export function scrubValueText(layer: AvailableLayer | undefined, index: number, stops: number): string {
  if (!layer) return 'No layers available'
  return `${LAYER_LABEL[layer.id]}, ${PROVENANCE_LABEL[layer.provenance]}. Layer ${index + 1} of ${stops}.`
}

const f = (n: number) => (Math.round(n * 100) / 100).toString()

/** SVG `points` for a normalised polygon drawn into a w x h box. */
export function polygonPoints(points: readonly NormPoint[], w: number, h: number): string {
  return points.map((p) => `${f(p.x * w)},${f(p.y * h)}`).join(' ')
}

/** One SVG path for a list of edges (pairs of vertex indices into `outline.points`). */
export function edgesPath(outline: Pick<MeshOutline, 'points'>, edges: Uint32Array, w: number, h: number): string {
  const pt = outline.points
  let d = ''
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const a = (edges[i] as number) * 2
    const b = (edges[i + 1] as number) * 2
    d += `M${f((pt[a] as number) * w)} ${f((pt[a + 1] as number) * h)}L${f((pt[b] as number) * w)} ${f((pt[b + 1] as number) * h)}`
  }
  return d
}

/**
 * Face anchor as a box in a w x h cutout box. `scale` is the face width in cutout widths (docs/06 anchor); the
 * height uses the stored `height` when present, else the same pixel size (a square reticle, labelled as the anchor).
 */
export function anchorBox(a: FaceAnchor, w: number, h: number) {
  const bw = a.scale * w
  const bh = a.height !== undefined && a.height > 0 ? a.height * h : bw
  return { cx: a.x * w, cy: a.y * h, w: bw, h: bh, deg: ((a.rotation ?? 0) * 180) / Math.PI }
}

/** Text equivalent of the stage for the current layer (screen readers, figure caption). */
export function describeLayer(layer: AvailableLayer, creatureName: string): string {
  const from = PROVENANCE_LABEL[layer.provenance]
  switch (layer.id) {
    case 'creature':
      return `${creatureName}, the living creature.`
    case 'anchor': {
      const a = layer.data.anchor
      return `Face anchor at ${Math.round(a.x * 100)}% across, ${Math.round(a.y * 100)}% down, ${Math.round(a.scale * 100)}% of the width, from the ${from}.`
    }
    case 'wireframe': {
      const o = layer.data.outline
      return `Mesh wireframe, ${o.triangleCount} triangles and ${o.vertexCount} vertices, from the ${from}.`
    }
    case 'polygon':
      return `Traced outline, ${layer.data.points.length} points, ${from}.`
    case 'mask':
      return `Product mask, ${'alpha' in layer.data ? `${layer.data.alpha.width} by ${layer.data.alpha.height} pixels, derived from the cutout` : 'from the stored record'}.`
    case 'photo':
      return 'The original photo, from the stored record.'
  }
}

/** Short mono stat for the specimen label, e.g. "412 TRIS · 230 VERTS". */
export function layerStat(layer: AvailableLayer): string | null {
  switch (layer.id) {
    case 'wireframe':
      return `${layer.data.outline.triangleCount} tris · ${layer.data.outline.vertexCount} verts`
    case 'polygon':
      return `${layer.data.points.length} points`
    case 'anchor':
      return `x ${layer.data.anchor.x.toFixed(2)} · y ${layer.data.anchor.y.toFixed(2)} · scale ${layer.data.anchor.scale.toFixed(2)}`
    case 'mask':
      return 'alpha' in layer.data ? `${layer.data.alpha.width} × ${layer.data.alpha.height} px` : null
    default:
      return null
  }
}
