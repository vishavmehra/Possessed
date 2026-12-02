/**
 * Product Autopsy view logic for the specimen label (feature-109 / N9). Pure and DOM-free so it is unit-testable.
 * The layers themselves come from `@/engine/autopsy`; this module only orders them for the scrub, words them in the
 * lab voice, and turns real geometry into draw-ready strings. Type-only imports keep the engine out of the Summon chunk.
 * No em dashes in any string (autopsy.test.ts scans `autopsyCopy`).
 */
import type { AutopsyLayer, AutopsyLayerId, AutopsyModel, AutopsyProvenance } from '@/engine/autopsy'
import type { FaceAnchor } from '@shared/schemas'
import { faceSize } from './draft'

/** Scrub order: 0 is the living creature, the last stop is the original photo (reverse of the pipeline). */
export const STOP_ORDER: readonly AutopsyLayerId[] = ['creature', 'anchor', 'wireframe', 'polygon', 'mask', 'photo']

export const autopsyCopy = {
  title: 'Autopsy',
  intro: 'Scrub back through what the lab really did, from the living creature to your photo.',
  depth: 'Autopsy depth',
  sliderStart: 'Alive',
  sliderEnd: 'Photo',
  building: 'Opening the specimen',
  buildingDetail: 'Reading the cutout and rebuilding its body mesh.',
  failed: 'The autopsy could not be set up.',
  failedHint: 'Your specimen is untouched. You can still save it.',
  stopLabel: {
    creature: 'Alive',
    anchor: 'Face',
    wireframe: 'Mesh',
    polygon: 'Outline',
    mask: 'Mask',
    photo: 'Photo',
  } satisfies Record<AutopsyLayerId, string>,
  stopName: {
    creature: 'Living creature',
    anchor: 'Face anchor',
    wireframe: 'Mesh wireframe',
    polygon: 'Silhouette polygon',
    mask: 'Isolation mask',
    photo: 'Original photo',
  } satisfies Record<AutopsyLayerId, string>,
  provenance: {
    stored: 'Record',
    live: 'Live rig',
    pipeline: 'This run',
    derived: 'Derived',
  } satisfies Record<AutopsyProvenance, string>,
  missingTag: 'Missing',
  missingHead: 'Not available for this specimen',
  stageLabel: 'Autopsy view',
} as const

export interface CaptionContext {
  keepOriginal: boolean
  anchorStatus: 'suggested' | 'adjusted' | 'confirmed'
}

export interface Caption {
  name: string
  tag: string
  /** one honest sentence: where the layer comes from */
  line: string
  /** text equivalent of the drawing */
  alt: string
  /** aria-valuetext for the slider thumb */
  valueText: string
}

const pct = (n: number) => `${Math.round(n * 100)} percent`
const anchorWord = { suggested: 'Suggested, not confirmed', adjusted: 'Adjusted, not confirmed', confirmed: 'Confirmed' } as const

/** Words one available layer. `layer.provenance` decides the source line, never the other way round. */
export function layerCaption(layer: Extract<AutopsyLayer, { status: 'available' }>, ctx: CaptionContext): Caption {
  const name = autopsyCopy.stopName[layer.id]
  const tag = autopsyCopy.provenance[layer.provenance]
  let line: string
  let alt: string
  switch (layer.id) {
    case 'photo': {
      line = ctx.keepOriginal
        ? 'Your photo, cropped here to the product box. The whole photo is saved with the specimen.'
        : 'Your photo, cropped here to the product box. It is not saved unless Keep original is on.'
      alt = 'Original photo, cropped to the product'
      break
    }
    case 'mask': {
      line =
        layer.provenance === 'derived'
          ? 'Read from the alpha channel of the cutout. The filled shape is the product.'
          : 'The mask this run produced. The filled shape is the product.'
      alt = 'Isolation mask, the product as a filled silhouette'
      break
    }
    case 'polygon': {
      const n = layer.data.points.length
      line =
        layer.provenance === 'pipeline'
          ? `The silhouette traced during isolation, ${n} points.`
          : `The silhouette traced from the cutout alpha, ${n} points.`
      alt = `Silhouette polygon, ${n} points, ${layer.provenance === 'pipeline' ? 'from this isolation run' : 'traced from the cutout alpha'}`
      break
    }
    case 'wireframe': {
      const t = layer.data.outline.triangleCount
      line =
        layer.provenance === 'live'
          ? `The mesh being rendered right now, ${t} triangles.`
          : `The creature's body mesh, rebuilt from the cutout alpha with the renderer's settings, ${t} triangles.`
      alt = `Mesh wireframe, ${t} triangles, ${layer.provenance === 'live' ? 'from the rendered rig' : 'rebuilt from the cutout alpha'}`
      break
    }
    case 'anchor': {
      const a = layer.data.anchor
      const where = `${pct(a.x)} across and ${pct(a.y)} down`
      line = `Where the face goes, ${where}. ${anchorWord[ctx.anchorStatus]}.`
      alt = `Face box on the product, ${where}, ${pct(faceSize(a).w)} of its width`
      break
    }
    case 'creature': {
      line = 'The finished creature. Name and personality come from the dossier.'
      alt = 'The living creature, as it will look when saved'
      break
    }
  }
  return { name, tag, line, alt, valueText: `${name}, ${tag.toLowerCase()}` }
}

export interface Stop {
  id: AutopsyLayerId
  layer: AutopsyLayer
  available: boolean
}

/** All six stops in scrub order, missing ones included (they are shown disabled, never hidden). */
export function scrubStops(model: AutopsyModel): Stop[] {
  return STOP_ORDER.map((id) => {
    const layer = model.layers.find((l) => l.id === id)
    return layer ? { id, layer, available: layer.status === 'available' } : null
  }).filter((s): s is Stop => s !== null)
}

/** The stops the slider walks: available only, creature first. Same order as the engine's `layerAtScrub`. */
export const availableStops = (model: AutopsyModel): Stop[] => scrubStops(model).filter((s) => s.available)

/** Slider index (0..n-1) to the engine's scrub position t (0..1), landing in the middle of that stop's slice. */
export const scrubT = (index: number, count: number): number => (count <= 0 ? 0 : (Math.min(Math.max(index, 0), count - 1) + 0.5) / count)

/** SVG path `M x y L x y` for every edge, in normalised 0..1 cutout coordinates. */
export function edgePath(points: Float32Array, edges: Uint32Array): string {
  const parts: string[] = []
  const f = (n: number) => String(Math.round(n * 10000) / 10000)
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const a = edges[i] as number
    const b = edges[i + 1] as number
    parts.push(`M${f(points[a * 2] as number)} ${f(points[a * 2 + 1] as number)}L${f(points[b * 2] as number)} ${f(points[b * 2 + 1] as number)}`)
  }
  return parts.join('')
}

/** SVG `points` attribute for the silhouette ring. */
export const polygonPoints = (ring: readonly { x: number; y: number }[]): string => ring.map((p) => `${Math.round(p.x * 10000) / 10000},${Math.round(p.y * 10000) / 10000}`).join(' ')

/** The face box in percent of the cutout, plus its rotation in degrees (same geometry as the anchor editor). */
export function anchorBox(a: FaceAnchor): { left: number; top: number; width: number; height: number; rotateDeg: number } {
  const { w, h } = faceSize(a)
  return { left: (a.x - w / 2) * 100, top: (a.y - h / 2) * 100, width: w * 100, height: h * 100, rotateDeg: ((a.rotation ?? 0) * 180) / Math.PI }
}

/** Crop rectangle (working-image pixels) clamped to the image, so a padded box never reads outside the photo. */
export function clampBox(box: { x: number; y: number; w: number; h: number }, img: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const x = Math.min(Math.max(Math.floor(box.x), 0), Math.max(img.w - 1, 0))
  const y = Math.min(Math.max(Math.floor(box.y), 0), Math.max(img.h - 1, 0))
  const w = Math.max(1, Math.min(Math.ceil(box.w), img.w - x))
  const h = Math.max(1, Math.min(Math.ceil(box.h), img.h - y))
  return { x, y, w, h }
}
