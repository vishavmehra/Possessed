/**
 * Product Autopsy layer model (docs/_handoff/FEATURE-PROPOSALS.md N9).
 *
 * Walks a creature back through the REAL data behind it, outermost first:
 *   creature (living) > face anchor > mesh wireframe > traced polygon > mask > original photo
 * The model is ordered from the photo inwards (`AUTOPSY_ORDER`), the order the Summon pipeline produced them.
 *
 * Honesty rules (CLAUDE.md, product steering):
 * - Every available layer carries data taken from stored records, the live renderer, this session's pipeline
 *   result, or a deterministic recomputation from one of those. `provenance` says which, `source` says from what.
 * - A layer with no data is `status: 'missing'` with a plain reason. Nothing is drawn for show.
 * - `isDemo` is propagated so the screen shows a DemoTag on demo creatures.
 *
 * Pure and DOM-free: image decoding happens in the screen (src/services/images.ts); the screen passes the decoded
 * cutout alpha (`alphaMask`) and, when it has one, the live CreatureView rig.
 */
import { Creature, FaceAnchor, NormPoint, Product, type ImageRef } from '../../../shared/schemas'
import type { AlphaMask, RigMesh } from '../rig/mesh'
import { meshOutline, rigMeshForCreature, type MeshOutline, type RigQuality } from '../rig/meshOutline'
import { silhouettePolygon } from '../vision/polygon'

export const AUTOPSY_ORDER = ['photo', 'mask', 'polygon', 'wireframe', 'anchor', 'creature'] as const
export type AutopsyLayerId = (typeof AUTOPSY_ORDER)[number]

/**
 * stored   = a persisted record field (Dexie / Demo Crypt)
 * live     = read from the creature currently being rendered (CreatureView.rig)
 * pipeline = this session's Summon result (not persisted)
 * derived  = recomputed now, deterministically, from another real layer (named in `source`)
 */
export type AutopsyProvenance = 'stored' | 'live' | 'pipeline' | 'derived'

export interface AutopsyLayerData {
  photo: { image: ImageRef }
  mask: { image: ImageRef } | { alpha: AlphaMask }
  polygon: { points: NormPoint[] }
  wireframe: { outline: MeshOutline }
  anchor: { anchor: FaceAnchor }
  creature: { creatureId: string; name: string; personalityCardId: Creature['personalityCardId']; appearance: Creature['appearance'] }
}

export type AutopsyLayer = {
  [K in AutopsyLayerId]:
    | { id: K; status: 'available'; provenance: AutopsyProvenance; source: string; data: AutopsyLayerData[K] }
    | { id: K; status: 'missing'; reason: string }
}[AutopsyLayerId]

export interface AutopsyModel {
  productId: string | null
  creatureId: string | null
  isDemo: boolean
  /** always 6 entries, in AUTOPSY_ORDER */
  layers: AutopsyLayer[]
  /** ids of the available layers, in AUTOPSY_ORDER */
  available: AutopsyLayerId[]
  missing: AutopsyLayerId[]
}

export interface AutopsyInput {
  product: Product | null | undefined
  creature?: Creature | null
  /** decoded cutout alpha (e.g. extractAlphaMask(image, CREATURE_RIG_PRESETS[quality].maskMaxDim)) */
  alphaMask?: AlphaMask | null
  /** the mesh being rendered right now (CreatureView.rig); preferred over a rebuild */
  rig?: RigMesh | null
  /** silhouette polygon from this session's SummonResult (not persisted in Product) */
  polygon?: readonly NormPoint[] | null
  /** rig build preset used for a rebuild when `rig` is absent (default 'high', matches CreatureView) */
  quality?: RigQuality
  /** alpha (0..255) above which a pixel counts as product when tracing the polygon. Default 10 (rig threshold). */
  alphaThreshold?: number
}

const missing = <K extends AutopsyLayerId>(id: K, reason: string): AutopsyLayer => ({ id, status: 'missing', reason }) as AutopsyLayer
const available = <K extends AutopsyLayerId>(id: K, provenance: AutopsyProvenance, source: string, data: AutopsyLayerData[K]): AutopsyLayer =>
  ({ id, status: 'available', provenance, source, data }) as AutopsyLayer

const validAlpha = (m: AlphaMask | null | undefined): m is AlphaMask =>
  !!m && Number.isInteger(m.width) && Number.isInteger(m.height) && m.width > 0 && m.height > 0 && m.alpha.length === m.width * m.height

const hasOpaque = (m: AlphaMask, threshold: number): boolean => {
  for (let i = 0; i < m.alpha.length; i++) if ((m.alpha[i] as number) > threshold) return true
  return false
}

/** Binary (0/255) mask for the polygon tracer. */
function binarize(m: AlphaMask, threshold: number) {
  const data = new Uint8Array(m.width * m.height)
  for (let i = 0; i < data.length; i++) data[i] = (m.alpha[i] as number) > threshold ? 255 : 0
  return { data, width: m.width, height: m.height }
}

const RingSchema = NormPoint.array().min(3)

/** Build the autopsy model. Never throws for missing data; every gap is reported as a missing layer. */
export function buildAutopsy(input: AutopsyInput): AutopsyModel {
  const threshold = Math.min(254, Math.max(0, Math.round(input.alphaThreshold ?? 10)))
  const parsedProduct = input.product ? Product.safeParse(input.product) : null
  const product = parsedProduct?.success ? parsedProduct.data : null
  const productReason = !input.product ? 'No product record was found for this creature.' : 'The stored product record failed validation.'
  const parsedCreature = input.creature ? Creature.safeParse(input.creature) : null
  const creature = parsedCreature?.success ? parsedCreature.data : null
  const alpha = validAlpha(input.alphaMask) ? input.alphaMask : null
  const alphaOpaque = alpha ? hasOpaque(alpha, threshold) : false

  const layers: AutopsyLayer[] = []

  // 1. original photo
  if (!product) layers.push(missing('photo', productReason))
  else if (product.original) layers.push(available('photo', 'stored', 'product.original', { image: product.original }))
  else layers.push(missing('photo', 'The original photo was not stored. Only the cutout was kept.'))

  // 2. mask
  if (product?.mask) layers.push(available('mask', 'stored', 'product.mask', { image: product.mask }))
  else if (alpha && alphaOpaque) layers.push(available('mask', 'derived', 'alpha channel of the stored cutout', { alpha }))
  else if (!product) layers.push(missing('mask', productReason))
  else if (alpha) layers.push(missing('mask', 'No mask was stored and the cutout has no opaque pixels.'))
  else layers.push(missing('mask', 'No mask was stored and the cutout alpha has not been decoded.'))

  // 3. traced polygon
  const piped = input.polygon ? RingSchema.safeParse(input.polygon.map((p) => ({ x: p.x, y: p.y }))) : null
  if (piped?.success) layers.push(available('polygon', 'pipeline', 'silhouette polygon from this Summon run', { points: piped.data }))
  else if (alpha && alphaOpaque) {
    const traced = RingSchema.safeParse(silhouettePolygon(binarize(alpha, threshold)))
    if (traced.success) layers.push(available('polygon', 'derived', 'traced from the cutout alpha (Moore boundary + Douglas-Peucker)', { points: traced.data }))
    else layers.push(missing('polygon', 'The cutout silhouette is too small to trace a polygon.'))
  } else if (piped && !piped.success) layers.push(missing('polygon', 'The Summon polygon is not a valid ring and no cutout alpha is available to trace one.'))
  else layers.push(missing('polygon', 'The polygon is not stored and no cutout alpha is available to trace it.'))

  // 4. mesh wireframe
  if (input.rig) {
    if (input.rig.emptyMask || input.rig.triangleCount === 0)
      layers.push(missing('wireframe', 'The renderer found no opaque pixels and used a plain rectangle, so there is no product mesh to show.'))
    else layers.push(available('wireframe', 'live', 'rig mesh of the creature being rendered', { outline: meshOutline(input.rig) }))
  } else if (product && alpha && alphaOpaque) {
    const aspect = product.cutoutSize.w / product.cutoutSize.h
    const rig = rigMeshForCreature(alpha, aspect, input.quality ?? 'high')
    layers.push(available('wireframe', 'derived', `rig mesh rebuilt from the cutout alpha (${input.quality ?? 'high'} preset)`, { outline: meshOutline(rig) }))
  } else if (!product) layers.push(missing('wireframe', productReason))
  else layers.push(missing('wireframe', 'No rendered rig and no decoded cutout alpha to build the mesh from.'))

  // 5. face anchor
  if (!product) layers.push(missing('anchor', productReason))
  else layers.push(available('anchor', 'stored', 'product.faceAnchor', { anchor: product.faceAnchor }))

  // 6. living creature
  if (!input.creature) layers.push(missing('creature', 'No creature record was given.'))
  else if (!creature) layers.push(missing('creature', 'The stored creature record failed validation.'))
  else if (product && creature.productId !== product.id) layers.push(missing('creature', 'This creature belongs to a different product.'))
  else
    layers.push(
      available('creature', 'stored', 'creature record', {
        creatureId: creature.id,
        name: creature.name,
        personalityCardId: creature.personalityCardId,
        appearance: creature.appearance,
      }),
    )

  return {
    productId: product?.id ?? null,
    creatureId: creature?.id ?? null,
    isDemo: !!(product?.isDemo || creature?.isDemo),
    layers,
    available: layers.filter((l) => l.status === 'available').map((l) => l.id),
    missing: layers.filter((l) => l.status === 'missing').map((l) => l.id),
  }
}

/**
 * Scrub position (0 = living creature, 1 = original photo) to the layer to show. Only available layers are stops;
 * the scrub range is split evenly between them. Returns null when nothing is available.
 */
export function layerAtScrub(model: AutopsyModel, t: number): AutopsyLayer | null {
  const stops = model.layers.filter((l) => l.status === 'available').reverse() // creature first
  if (stops.length === 0) return null
  const u = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0
  const i = Math.min(stops.length - 1, Math.floor(u * stops.length))
  return stops[i] ?? null
}
