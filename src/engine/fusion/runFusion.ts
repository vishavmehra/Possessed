/**
 * runFusion: the Stitch orchestrator (CLAUDE.md §3.3, docs/06 §6 F17-F22).
 *
 *   concept (spirit /fuse) -> cut plan -> validate OR deterministic default split (F19) -> combine (cutout + polygon +
 *   seamPath) -> blended creature config (F21) -> Fusion record + new Creature + fused Product
 *
 * Guarantees (property-tested in runFusion.test.ts with fakes):
 * - the parents (`a`, `b`) are only read, never mutated, never shared by reference with the result;
 * - the same creature twice is blocked before anything runs;
 * - it never writes to storage: any failure or cancellation leaves both sources exactly as they were (persist.ts is the
 *   only writer, and only the screen calls it after success);
 * - same inputs + same injected clock/ids/spirit => same result (the engine adds no randomness of its own).
 */
import {
  Creature as CreatureSchema,
  Fusion as FusionSchema,
  FusionConcept as FusionConceptSchema,
  FusionCutPlan as FusionCutPlanSchema,
  Product as ProductSchema,
} from '@shared/schemas'
import type { BrandProfile, Creature, FaceAnchor, Fusion, FusionConcept, FusionCutPlan, FuseRequest, FuseResponse, NormPoint, Product } from '@shared/schemas'
import { blendCreatureConfig } from '@shared/personalityBlend'
import { spirit, type SpiritResult } from '@/services/spirit'
import { composeFusion, sourceSize, type ComposeResult, type FusionCanvas, type FusionSource } from './compose'
import { resolveCutPlan } from './cutPlan'
import { isClosedPolygon, selfIntersects } from './geometry'
import type { StitchMark } from './seams'

/* ───────────────────────── types ───────────────────────── */

export interface FusionSide {
  creature: Creature
  product: Product
  /** decoded transparent cutout of `product.cutout` (e.g. `await loadImage(product.cutout)`) */
  cutout?: FusionSource
  /** parent silhouette, normalised to the cutout. Optional: only sanity-checked (a bad one becomes a warning). */
  polygon?: readonly NormPoint[]
}

export type FusionErrorCode =
  | 'same_creature'
  | 'missing_asset'
  | 'mismatch'
  | 'cancelled'
  | 'concept_failed'
  | 'compose_failed'
  | 'invalid_result'

export class FusionRunError extends Error {
  readonly code: FusionErrorCode
  readonly reasons: string[]
  constructor(code: FusionErrorCode, reasons: string[]) {
    super(`Fusion ${code}: ${reasons.join('; ')}`)
    this.name = 'FusionRunError'
    this.code = code
    this.reasons = reasons
  }
}

export interface FusionSpiritInfo {
  /** 'offline' = deterministic local spirit: the UI must label it, never present it as live AI */
  mode: SpiritResult<unknown>['mode']
  fallbackReason?: string
  provider?: string
  model?: string
  guardrail?: { blocked: boolean; reasons: string[] }
}

export interface FusionBlendInfo {
  /** B's share of the blend (0 = exactly A, 1 = exactly B) */
  weight: number
  dominant: 'a' | 'b'
  writingStyle: string
  animation: ReturnType<typeof blendCreatureConfig>['animation']
}

export type FusionProgress =
  | { stage: 'concept'; concept: FusionConcept; spirit: FusionSpiritInfo }
  | { stage: 'cutPlan'; /** exactly what the spirit returned, unvalidated */ raw: unknown }
  | { stage: 'validate'; ok: boolean; usedDefault: boolean; errors: string[]; plan: FusionCutPlan }
  | {
      stage: 'combine'
      /** clean cutout (no stitches): animate over it */
      canvas: FusionCanvas
      size: { w: number; h: number }
      seamPath: NormPoint[]
      polygon: NormPoint[]
      stitches: StitchMark[]
      faceAnchor: FaceAnchor
      style: 'stitched' | 'collage'
      usedDefault: boolean
    }
  | { stage: 'creature'; creature: Creature; blend: FusionBlendInfo }

export interface FusionDeps {
  /** default: `spirit.fuse` (offline-labelled when the router is unreachable) */
  fuse?: (req: FuseRequest, o?: { signal?: AbortSignal }) => Promise<SpiritResult<FuseResponse>>
  /** default: `blendCreatureConfig` from shared/personalityBlend.ts (F21) */
  blend?: typeof blendCreatureConfig
  /** default: `composeFusion` (canvas). Inject a fake to run in node. */
  compose?: typeof composeFusion
  brand?: BrandProfile
  onProgress?: (e: FusionProgress) => void
  /** ISO timestamp source (default: new Date().toISOString()) */
  now?: () => string
  /** id source, `newId('creature')` (default: `${prefix}_${uuid12}`, same shape as services/db.newId) */
  newId?: (prefix: string) => string
}

export interface FusionResult {
  fusion: Fusion
  creature: Creature
  /** the fused creature's Product; cutout/mask refs point at `cutoutBlobId` / `maskBlobId` (written by persistFusion) */
  product: Product
  cutoutBlob: Blob
  maskBlob: Blob
  cutoutBlobId: string
  maskBlobId: string
  /** clean cutout, no stitches (animate over it) */
  canvas: FusionCanvas
  size: { w: number; h: number }
  /** the visible seam, normalised to the fused cutout (y down), <= 64 points: feed `<StitchSeam seamPath>` */
  seamPath: NormPoint[]
  /** closed silhouette of the fused creature, normalised to the cutout */
  polygon: NormPoint[]
  stitches: StitchMark[]
  faceAnchor: FaceAnchor
  colors: string[]
  concept: FusionConcept
  /** the plan that was really rendered (the default split when the AI plan was rejected) */
  cutPlan: FusionCutPlan
  style: 'stitched' | 'collage'
  /** F19: used = the deterministic default split replaced the AI plan */
  fallback: { used: boolean; reasons: string[] }
  spirit: FusionSpiritInfo
  blend: FusionBlendInfo
  warnings: string[]
}

/* ───────────────────────── pair check ───────────────────────── */

export interface PairCheck {
  ok: boolean
  code?: FusionErrorCode
  reasons: string[]
}

const hasPixels = (img: FusionSource | undefined) => {
  if (!img) return false
  const { w, h } = sourceSize(img)
  return w > 0 && h > 0
}

/** Pure, synchronous: may these two be fused? Use it to enable the lever and to explain a disabled state. */
export function checkFusionPair(a: FusionSide | null | undefined, b: FusionSide | null | undefined): PairCheck {
  const reasons: string[] = []
  let code: FusionErrorCode | undefined
  const fail = (c: FusionErrorCode, why: string) => {
    code ??= c
    reasons.push(why)
  }
  if (!a || !b) return { ok: false, code: 'missing_asset', reasons: ['Place a creature on both slots'] }
  if (a.creature.id === b.creature.id) fail('same_creature', 'A creature cannot be fused with itself: pick two different creatures')
  for (const [slot, s] of [['A', a], ['B', b]] as const) {
    if (s.creature.productId !== s.product.id) fail('mismatch', `Slot ${slot}: ${s.creature.name} does not belong to product ${s.product.name}`)
    if (!hasPixels(s.cutout)) fail('missing_asset', `Slot ${slot}: the cutout image of ${s.creature.name} is missing or not decoded yet`)
  }
  return { ok: reasons.length === 0, ...(code ? { code } : {}), reasons }
}

/* ───────────────────────── helpers ───────────────────────── */

const fit = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`)
const defaultNewId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 12)}`
const inUnit = (p: NormPoint) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
const saneRing = (poly: readonly NormPoint[]) => {
  const pts = poly.map((p) => ({ x: p.x, y: p.y }))
  return poly.length >= 3 && poly.every(inUnit) && isClosedPolygon(pts) && !selfIntersects(pts)
}
const BOUNDS: NormPoint[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]

const issues = (e: { issues: Array<{ path: PropertyKey[]; message: string }> }) =>
  e.issues.slice(0, 5).map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`)

/* ───────────────────────── main ───────────────────────── */

export async function runFusion(a: FusionSide, b: FusionSide, deps: FusionDeps = {}, signal?: AbortSignal): Promise<FusionResult> {
  const emit = (e: FusionProgress) => {
    try {
      deps.onProgress?.(e)
    } catch {
      // a broken progress listener must never abort a fusion
    }
  }
  const cancelled = () => new FusionRunError('cancelled', ['Fusion was cancelled'])
  const guard = () => {
    if (signal?.aborted) throw cancelled()
  }
  const now = deps.now ?? (() => new Date().toISOString())
  const newId = deps.newId ?? defaultNewId
  const blend = deps.blend ?? blendCreatureConfig
  const compose = deps.compose ?? composeFusion
  const fuse = deps.fuse ?? ((req, o) => spirit.fuse(req, o))

  guard()
  const pair = checkFusionPair(a, b)
  if (!pair.ok) throw new FusionRunError(pair.code ?? 'missing_asset', pair.reasons)
  const imgA = a.cutout as FusionSource
  const imgB = b.cutout as FusionSource
  const warnings: string[] = []
  for (const [slot, s] of [['A', a], ['B', b]] as const) {
    if (s.polygon && !saneRing(s.polygon)) warnings.push(`Slot ${slot}: the supplied silhouette polygon is not a valid closed ring (ignored)`)
  }

  /* 1. concept + cut plan from the spirit ------------------------------------------------------------------- */
  // deep copies: an injected fuse/blend can never mutate the parents, even by accident
  const req: FuseRequest = structuredClone({
    a: { name: a.creature.name, personality: a.creature.personalityCardId, identity: a.product.identity },
    b: { name: b.creature.name, personality: b.creature.personalityCardId, identity: b.product.identity },
    ...(deps.brand ? { brand: deps.brand } : {}),
  })
  let res: SpiritResult<FuseResponse>
  try {
    res = await fuse(req, { signal })
  } catch (e) {
    if (signal?.aborted || (e as { code?: string })?.code === 'ABORTED') throw cancelled()
    throw new FusionRunError('concept_failed', [e instanceof Error ? e.message : 'the spirit failed to produce a fusion concept'])
  }
  guard()
  const conceptParsed = FusionConceptSchema.safeParse(res?.data?.concept)
  if (!conceptParsed.success) throw new FusionRunError('concept_failed', ['the spirit returned an invalid fusion concept', ...issues(conceptParsed.error)])
  const concept = conceptParsed.data
  const spiritInfo: FusionSpiritInfo = {
    mode: res.mode,
    ...(res.fallbackReason ? { fallbackReason: res.fallbackReason } : {}),
    ...(res.provider ? { provider: res.provider } : {}),
    ...(res.model ? { model: res.model } : {}),
    ...(res.guardrail ? { guardrail: res.guardrail } : {}),
  }
  emit({ stage: 'concept', concept, spirit: spiritInfo })
  const rawPlan: unknown = res.data?.cutPlan
  emit({ stage: 'cutPlan', raw: rawPlan })

  /* 2. validate, or the deterministic default split (F19) ----------------------------------------------------- */
  const names = { a: a.creature.name, b: b.creature.name }
  const srcA = { name: names.a, size: sourceSize(imgA) }
  const srcB = { name: names.b, size: sourceSize(imgB) }
  const resolved = resolveCutPlan(rawPlan, srcA, srcB, { torn: true })
  let usedDefault = resolved.fallback
  let planIn = resolved.plan
  const reasons = [...resolved.errors]
  emit({ stage: 'validate', ok: !usedDefault, usedDefault, errors: reasons, plan: planIn })

  /* 3. combine ------------------------------------------------------------------------------------------------ */
  const render = (plan: FusionCutPlan, forceCollage: boolean) => compose(imgA, imgB, plan, { bakeStitches: 'separate', forceCollage, names })
  let composed: ComposeResult
  try {
    composed = await render(planIn, usedDefault)
  } catch (e) {
    guard()
    const why = e instanceof Error ? e.message : 'composition failed'
    if (usedDefault) throw new FusionRunError('compose_failed', [why])
    // the AI plan was geometrically valid but left nothing to show: retry once with the default split
    usedDefault = true
    reasons.push(`the plan could not be rendered (${why})`)
    planIn = resolveCutPlan(null, srcA, srcB, { forceFallback: true, torn: true }).plan
    emit({ stage: 'validate', ok: false, usedDefault, errors: reasons, plan: planIn })
    try {
      composed = await render(planIn, true)
    } catch (e2) {
      guard()
      throw new FusionRunError('compose_failed', [...reasons, e2 instanceof Error ? e2.message : 'composition failed'])
    }
  }
  guard()

  const seamParsed = FusionCutPlanSchema.shape.seamPath.safeParse(composed.seamPath)
  if (!seamParsed.success) throw new FusionRunError('invalid_result', ['the fused seam is not a valid path', ...issues(seamParsed.error)])
  if (!(composed.size.w >= 1 && composed.size.h >= 1)) throw new FusionRunError('invalid_result', ['the fused cutout is empty'])
  let polygon: NormPoint[] = composed.polygon.map((p) => ({ x: p.x, y: p.y }))
  if (!saneRing(polygon)) {
    warnings.push('the silhouette trace of the fused creature was invalid; its bounding box is used instead')
    polygon = BOUNDS.map((p) => ({ ...p }))
  }
  const style = composed.style
  emit({
    stage: 'combine',
    canvas: composed.canvas,
    size: composed.size,
    seamPath: seamParsed.data,
    polygon,
    stitches: composed.stitches,
    faceAnchor: composed.faceAnchor,
    style,
    usedDefault,
  })

  /* 4. blended creature (F21) --------------------------------------------------------------------------------- */
  const plan = composed.plan
  const pA = plan.sourceA.proportion
  const pB = plan.sourceB.proportion
  const weight = Math.min(1, Math.max(0, pB / (pA + pB)))
  // structuredClone: the blend may hand back arrays owned by a parent (accessories); the child must own its data
  const cfg = structuredClone(blend(structuredClone(a.creature), structuredClone(b.creature), weight, { personalityCardId: concept.personalityCardId }))
  const stamp = now()
  const creatureId = newId('creature')
  const productId = newId('product')
  const cutoutBlobId = newId('blob')
  const maskBlobId = newId('blob')

  const creature: Creature = {
    id: creatureId,
    productId,
    name: fit(concept.name, 60),
    personalityCardId: cfg.personalityCardId,
    ...(cfg.catchphrase !== undefined ? { catchphrase: cfg.catchphrase } : {}),
    sliders: cfg.sliders,
    voiceConfig: cfg.voiceConfig,
    appearance: cfg.appearance,
    isFusion: true,
    parentCreatureIds: [a.creature.id, b.creature.id],
    cursedVariant: cfg.cursedVariant,
    isDemo: false,
    createdAt: stamp,
    updatedAt: stamp,
  }
  const blendInfo: FusionBlendInfo = { weight, dominant: cfg.dominant, writingStyle: cfg.writingStyle, animation: cfg.animation }

  const colors = composed.colors.length ? composed.colors.slice(0, 6) : [cfg.appearance.accent]
  const product: Product = {
    id: productId,
    name: fit(concept.name, 80),
    category: fit(`${a.product.category} + ${b.product.category}`, 60),
    cutout: { kind: 'blob', blobId: cutoutBlobId },
    mask: { kind: 'blob', blobId: maskBlobId },
    cutoutSize: { w: composed.size.w, h: composed.size.h },
    identity: {
      category: fit(`${a.product.category} + ${b.product.category}`, 60),
      productName: fit(concept.name, 80),
      colors,
      likelyUse: fit(concept.pitch, 200),
      targetBuyer: fit(concept.targetBuyer, 200),
      visualDescription: fit(`${concept.pitch} ${concept.tagline}`, 500),
      // a fusion is a concept, not a real product: it inherits no facts, so shopper answers can never claim any
      productFacts: [],
      confidence: Math.min(a.product.identity.confidence, b.product.identity.confidence),
      faceAnchor: composed.faceAnchor,
      defaultPersonality: cfg.personalityCardId,
    },
    facts: [],
    faceAnchor: composed.faceAnchor,
    isDemo: false,
    createdAt: stamp,
    updatedAt: stamp,
  }
  emit({ stage: 'creature', creature, blend: blendInfo })

  const fusion: Fusion = {
    id: newId('fusion'),
    creatureAId: a.creature.id,
    creatureBId: b.creature.id,
    concept,
    cutPlan: plan,
    resultingCreatureId: creatureId,
    createdAt: stamp,
  }

  // never hand the app a record its own schemas reject
  const bad: string[] = []
  for (const [name, schema, value] of [['product', ProductSchema, product], ['creature', CreatureSchema, creature], ['fusion', FusionSchema, fusion]] as const) {
    const r = schema.safeParse(value)
    if (!r.success) bad.push(...issues(r.error).map((m) => `${name}.${m}`))
  }
  if (bad.length) throw new FusionRunError('invalid_result', bad)

  return {
    fusion,
    creature,
    product,
    cutoutBlob: composed.cutoutBlob,
    maskBlob: composed.maskBlob,
    cutoutBlobId,
    maskBlobId,
    canvas: composed.canvas,
    size: { w: composed.size.w, h: composed.size.h },
    seamPath: seamParsed.data,
    polygon,
    stitches: composed.stitches,
    faceAnchor: composed.faceAnchor,
    colors,
    concept,
    cutPlan: plan,
    style,
    fallback: { used: usedDefault || composed.fallback.used, reasons: [...reasons, ...composed.fallback.reasons.filter((r) => !reasons.includes(r))] },
    spirit: spiritInfo,
    blend: blendInfo,
    warnings,
  }
}
