/**
 * POSSESSED — shared domain contracts (app + Spirit Router worker).
 *
 * Source of truth: docs/06_FEATURE_SPECIFICATIONS.md §17 (data model), §4.6 (face anchor),
 * §6.4 (cut plan), docs/07_AI_AND_VOICE_ARCHITECTURE.md (ProductFact, ReelScript),
 * docs/05_TECHNICAL_ARCHITECTURE.md (AskResponse), CLAUDE.md (formats, hooks, personalities).
 *
 * RULES FOR CONTRIBUTORS (humans and agents):
 * - Changes must be ADDITIVE (new optional fields / new schemas). Never rename or remove a field
 *   other modules may rely on without updating every importer in the same change.
 * - Every AI response must be validated with these schemas before use.
 * - Coordinates are normalised 0..1 relative to the cutout image bounds, origin top-left, y down.
 */
import { z } from 'zod'

export const CONTRACT_VERSION = 1

/* ───────────────────────── Personalities ───────────────────────── */

export const PERSONALITY_IDS = [
  'dramatic-diva',
  'sleepy-grandpa',
  'hype-monster',
  'savage-critic',
  'gym-bro',
  'royal-snob',
  'bollywood-hero',
  'conspiracy-uncle',
  'cosmic-oracle',
  'shy-ghost',
  'grumpy-pirate',
  'nervous-intern',
] as const
export const PersonalityId = z.enum(PERSONALITY_IDS)
export type PersonalityId = z.infer<typeof PersonalityId>

export const LANGUAGES = ['en', 'hi', 'hinglish'] as const
export const Language = z.enum(LANGUAGES)
export type Language = z.infer<typeof Language>

/* ───────────────────────── Geometry ───────────────────────── */

export const NormPoint = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
})
export type NormPoint = z.infer<typeof NormPoint>

/** docs/06 §4.6 — normalised to cutout bounds. scale = face width / cutout width. rotation in radians. */
export const FaceAnchor = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  scale: z.number().min(0.05).max(1),
  rotation: z.number().min(-Math.PI).max(Math.PI).optional(),
  width: z.number().min(0).max(1).optional(),
  height: z.number().min(0).max(1).optional(),
  confidence: z.number().min(0).max(1).optional(),
})
export type FaceAnchor = z.infer<typeof FaceAnchor>

/* ───────────────────────── Identity (/identify) ───────────────────────── */

export const ProductFact = z.object({
  key: z.string().min(1).max(80),
  value: z.string().min(1).max(400),
  source: z.enum(['user_provided', 'visible_text', 'verified_reference', 'model_inference']),
  confidence: z.number().min(0).max(1),
  verified: z.boolean(),
})
export type ProductFact = z.infer<typeof ProductFact>

export const ProductIdentity = z.object({
  category: z.string().min(1).max(60),
  brandGuess: z.string().max(80).optional(),
  productName: z.string().max(80).optional(),
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(6),
  material: z.string().max(60).optional(),
  likelyUse: z.string().min(1).max(200),
  targetBuyer: z.string().max(200).optional(),
  visualDescription: z.string().min(1).max(500),
  productFacts: z.array(ProductFact).max(30),
  confidence: z.number().min(0).max(1),
  faceAnchor: FaceAnchor,
  defaultPersonality: PersonalityId,
})
export type ProductIdentity = z.infer<typeof ProductIdentity>

/* ───────────────────────── Creature ───────────────────────── */

export const Sliders = z.object({
  drama: z.number().min(0).max(100),
  sass: z.number().min(0).max(100),
  energy: z.number().min(0).max(100),
  spookiness: z.number().min(0).max(100),
})
export type Sliders = z.infer<typeof Sliders>

export const EYE_STYLES = ['round', 'sleepy', 'sharp', 'sparkle', 'spiral', 'hollow', 'button', 'wide'] as const
export const MOUTH_STYLES = ['classic', 'fangs', 'grin', 'pout', 'gap-tooth', 'ghostly'] as const
export const EyeStyle = z.enum(EYE_STYLES)
export const MouthStyle = z.enum(MOUTH_STYLES)
export type EyeStyle = z.infer<typeof EyeStyle>
export type MouthStyle = z.infer<typeof MouthStyle>

/** Voice settings. rate/pitch are multipliers (1 = neutral). engineVoice is engine specific (e.g. a Kokoro voice id). */
export const VoiceConfig = z.object({
  engine: z.enum(['webspeech', 'kokoro', 'silent']),
  engineVoice: z.string().max(60).optional(),
  rate: z.number().min(0.5).max(2),
  pitch: z.number().min(0.5).max(2),
  language: Language,
})
export type VoiceConfig = z.infer<typeof VoiceConfig>

export const CreatureAppearance = z.object({
  eyeStyle: EyeStyle,
  mouthStyle: MouthStyle,
  accessories: z.array(z.string().max(40)).max(4),
  /** hex accent used for glow / UI tint, usually the product's dominant colour */
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
})
export type CreatureAppearance = z.infer<typeof CreatureAppearance>

/** Image reference: a static URL (demo assets) or an IndexedDB blob id (summoned products). */
export const ImageRef = z.union([
  z.object({ kind: z.literal('url'), url: z.string().min(1) }),
  z.object({ kind: z.literal('blob'), blobId: z.string().min(1) }),
])
export type ImageRef = z.infer<typeof ImageRef>

export const Product = z.object({
  id: z.string().min(1),
  brandId: z.string().optional(),
  name: z.string().min(1).max(80),
  category: z.string().min(1).max(60),
  original: ImageRef.optional(),
  cutout: ImageRef,
  mask: ImageRef.optional(),
  /** cutout pixel size, needed to keep aspect ratio in every renderer */
  cutoutSize: z.object({ w: z.number().int().positive(), h: z.number().int().positive() }),
  identity: ProductIdentity,
  facts: z.array(ProductFact),
  faceAnchor: FaceAnchor,
  trackingTarget: ImageRef.optional(),
  isDemo: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type Product = z.infer<typeof Product>

export const Creature = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  name: z.string().min(1).max(60),
  personalityCardId: PersonalityId,
  catchphrase: z.string().max(140).optional(),
  sliders: Sliders,
  voiceConfig: VoiceConfig,
  appearance: CreatureAppearance,
  isFusion: z.boolean(),
  parentCreatureIds: z.array(z.string()),
  cursedVariant: z.boolean(),
  isDemo: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type Creature = z.infer<typeof Creature>

/* ───────────────────────── Fusion (/fuse) ───────────────────────── */

export const FusionConcept = z.object({
  name: z.string().min(1).max(60),
  tagline: z.string().min(1).max(120),
  pitch: z.string().min(1).max(240),
  features: z.array(z.string().min(1).max(160)).length(3),
  targetBuyer: z.string().min(1).max(200),
  priceBand: z.string().min(1).max(60),
  collaborationReason: z.string().min(1).max(400),
  personalityName: z.string().min(1).max(60),
  personalityDescription: z.string().min(1).max(300),
  /** maps the fused personality onto one of the 12 rig/voice presets */
  personalityCardId: PersonalityId,
})
export type FusionConcept = z.infer<typeof FusionConcept>

const CutTransform = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  scale: z.number().positive().max(4),
  rotation: z.number().min(-Math.PI).max(Math.PI),
})

/** docs/06 §6.4 — versioned. region is a semantic hint (e.g. "top", "cap", "body", "left"). */
export const FusionCutPlan = z.object({
  version: z.literal(1),
  sourceA: z.object({ region: z.string().min(1).max(40), proportion: z.number().min(0.1).max(0.9), transform: CutTransform }),
  sourceB: z.object({ region: z.string().min(1).max(40), proportion: z.number().min(0.1).max(0.9), transform: CutTransform }),
  seamPath: z.array(NormPoint).min(2).max(64),
})
export type FusionCutPlan = z.infer<typeof FusionCutPlan>

export const FuseResponse = z.object({ concept: FusionConcept, cutPlan: FusionCutPlan })
export type FuseResponse = z.infer<typeof FuseResponse>

export const Fusion = z.object({
  id: z.string(),
  creatureAId: z.string(),
  creatureBId: z.string(),
  concept: FusionConcept,
  cutPlan: FusionCutPlan,
  resultingCreatureId: z.string(),
  createdAt: z.string(),
})
export type Fusion = z.infer<typeof Fusion>

/* ───────────────────────── Reels (/script) ───────────────────────── */

export const REEL_FORMATS = ['roast_battle', 'fusion_birth', 'product_confession', 'launch_teaser', 'customer_qa'] as const
export const ReelFormat = z.enum(REEL_FORMATS)
export type ReelFormat = z.infer<typeof ReelFormat>

export const HOOK_STYLES = ['question', 'shock', 'joke'] as const
export const HookStyle = z.enum(HOOK_STYLES)
export type HookStyle = z.infer<typeof HookStyle>

export const EMOTIONS = ['idle', 'happy', 'laugh', 'anger', 'surprise', 'shock', 'sadness', 'smug', 'fear', 'recoil'] as const
export const Emotion = z.enum(EMOTIONS)
export type Emotion = z.infer<typeof Emotion>

export const ReelScene = z.object({
  sceneNumber: z.number().int().min(1),
  durationSeconds: z.number().min(0.5).max(15),
  /** which creature speaks (index into Reel.creatureIds) */
  speaker: z.number().int().min(0).max(3).default(0),
  visualDescription: z.string().max(300),
  dialogue: z.string().max(300),
  emotion: Emotion,
  cameraDirection: z.enum(['static', 'push_in', 'pull_out', 'shake', 'pan_left', 'pan_right', 'whip']),
  transition: z.enum(['cut', 'smoke', 'glitch', 'flash', 'stitch']),
  onScreenText: z.string().max(80).optional(),
})
export type ReelScene = z.infer<typeof ReelScene>

export const ReelScript = z.object({
  title: z.string().min(1).max(80),
  format: ReelFormat,
  hookStyle: HookStyle,
  targetDurationSeconds: z.number().min(15).max(30),
  hook: z.string().min(1).max(160),
  scenes: z.array(ReelScene).min(2).max(10),
  caption: z.string().max(300),
  hashtags: z.array(z.string().max(40)).max(8),
  callToAction: z.string().max(80),
  language: Language,
})
export type ReelScript = z.infer<typeof ReelScript>

/* ───────────────────────── Speak / Ask ───────────────────────── */

export const SpeakResponse = z.object({
  text: z.string().min(1).max(600),
  emotion: Emotion,
  language: Language,
})
export type SpeakResponse = z.infer<typeof SpeakResponse>

export const AskResponse = z.object({
  answer: z.string().min(1).max(600),
  supportingFacts: z.array(z.string()).optional(),
  confidence: z.number().min(0).max(1).optional(),
  needsHumanReview: z.boolean().optional(),
  /** set when the guardrail rewrote or blocked an unsupported claim */
  guardrail: z.object({ blocked: z.boolean(), reasons: z.array(z.string()) }).optional(),
  emotion: Emotion.optional(),
})
export type AskResponse = z.infer<typeof AskResponse>

/* ───────────────────────── Brand & Whispers ───────────────────────── */

export const BrandProfile = z.object({
  id: z.string(),
  name: z.string().min(1).max(80),
  tone: z.string().max(200),
  rules: z.array(z.string().max(200)).max(30),
  bannedWords: z.array(z.string().max(40)).max(100),
  facts: z.array(ProductFact).max(50),
  restrictions: z.array(z.string().max(200)).max(30),
  requireHumanApproval: z.boolean(),
})
export type BrandProfile = z.infer<typeof BrandProfile>

export const Whisper = z.object({
  id: z.string(),
  productId: z.string(),
  question: z.string().min(1).max(500),
  answer: z.string().optional(),
  language: z.string(),
  topicId: z.string().optional(),
  /** true for seeded demo data — must be labelled as demo in every UI */
  isDemo: z.boolean().default(false),
  createdAt: z.string(),
})
export type Whisper = z.infer<typeof Whisper>

/* ───────────────────────── Request bodies ───────────────────────── */

export const IdentifyRequest = z.object({
  /** base64 JPEG/PNG of the product crop ONLY (never full camera frames) */
  imageBase64: z.string().min(16).max(2_800_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  hint: z.string().max(120).optional(),
  /** (additive, SPIRIT) client-extracted dominant colours of the cutout; also feeds the offline identity */
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(6).optional(),
  /** (additive, SPIRIT) user-chosen category, e.g. from a manual correction step */
  category: z.string().max(60).optional(),
})
export const SpeakRequest = z.object({
  creature: z.object({ name: z.string(), personality: PersonalityId, sliders: Sliders, language: Language, catchphrase: z.string().optional() }),
  identity: ProductIdentity.pick({ category: true, productName: true, brandGuess: true, likelyUse: true, productFacts: true }),
  history: z.array(z.object({ role: z.enum(['user', 'creature']), text: z.string().max(600) })).max(12),
  message: z.string().min(1).max(500),
  brand: BrandProfile.optional(),
})
export const FuseRequest = z.object({
  a: z.object({ name: z.string(), personality: PersonalityId, identity: ProductIdentity }),
  b: z.object({ name: z.string(), personality: PersonalityId, identity: ProductIdentity }),
  brand: BrandProfile.optional(),
})
export const ScriptRequest = z.object({
  format: ReelFormat,
  hookStyle: HookStyle,
  language: Language,
  creatures: z.array(z.object({ name: z.string(), personality: PersonalityId, identity: ProductIdentity })).min(1).max(2),
  brief: z.string().max(600).optional(),
  brand: BrandProfile.optional(),
})
export const AskRequest = z.object({
  productId: z.string(),
  question: z.string().min(1).max(500),
  creature: z.object({ name: z.string(), personality: PersonalityId, language: Language }),
  identity: ProductIdentity,
  brand: BrandProfile.optional(),
})
export type IdentifyRequest = z.infer<typeof IdentifyRequest>
export type SpeakRequest = z.infer<typeof SpeakRequest>
export type FuseRequest = z.infer<typeof FuseRequest>
export type ScriptRequest = z.infer<typeof ScriptRequest>
export type AskRequest = z.infer<typeof AskRequest>

/* ───────────────────────── Spirit Router envelope (additive — SPIRIT agent) ─────────────────────────
 * Wire contract between src/services/spirit.ts and worker/src/index.ts.
 * Success: HTTP 200 `{ ok: true, data, meta }` + header `x-spirit-mode`. Error: `{ error: {...} }` (docs/05 §15.2 ∪ docs/16 §12).
 */

export const SPIRIT_TASKS = ['identify', 'speak', 'fuse', 'script', 'ask'] as const
export const SpiritTask = z.enum(SPIRIT_TASKS)
export type SpiritTask = z.infer<typeof SpiritTask>

/** live = fresh provider answer · cache = previously generated live answer · offline = deterministic local spirit (labelled, never "AI success") */
export const SPIRIT_MODES = ['live', 'cache', 'offline'] as const
export const SpiritMode = z.enum(SPIRIT_MODES)
export type SpiritMode = z.infer<typeof SpiritMode>

export const SPIRIT_ERROR_CODES = [
  'INVALID_INPUT',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'METHOD_NOT_ALLOWED',
  'NOT_FOUND',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'RATE_LIMITED',
  'PROVIDER_UNAVAILABLE',
  'MODEL_TIMEOUT',
  'INVALID_MODEL_OUTPUT',
  'BUDGET_EXCEEDED',
  'INTERNAL_ERROR',
] as const
export const SpiritErrorCode = z.enum(SPIRIT_ERROR_CODES)
export type SpiritErrorCode = z.infer<typeof SpiritErrorCode>

export const SpiritErrorBody = z.object({
  error: z.object({
    code: SpiritErrorCode,
    message: z.string(),
    requestId: z.string(),
    retryable: z.boolean(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).max(10).optional(),
  }),
})
export type SpiritErrorBody = z.infer<typeof SpiritErrorBody>

export const SpiritMeta = z.object({
  requestId: z.string(),
  mode: SpiritMode,
  /** 'gemini' | 'anthropic' | 'offline' */
  provider: z.string().optional(),
  model: z.string().optional(),
  latencyMs: z.number().nonnegative(),
  cached: z.boolean(),
  promptVersion: z.string().optional(),
  attempts: z.number().int().nonnegative().optional(),
  /** why the offline spirit answered when a live answer was expected (no_provider, timeout, invalid_output, rate_limited, budget, ...) */
  fallbackReason: z.string().optional(),
  guardrail: z.object({ blocked: z.boolean(), reasons: z.array(z.string()) }).optional(),
})
export type SpiritMeta = z.infer<typeof SpiritMeta>

/** `{ ok: true, data, meta }` for a given data schema */
export function spiritEnvelope<T extends z.ZodType>(data: T) {
  return z.object({ ok: z.literal(true), data, meta: SpiritMeta })
}

/** Per-task latency budgets in ms (worker enforces; client waits attempt-free total + grace). docs/07 §24 targets. */
export const SPIRIT_TASK_BUDGET_MS: Record<SpiritTask, { attempt: number; total: number }> = {
  identify: { attempt: 15_000, total: 25_000 },
  speak: { attempt: 7_000, total: 12_000 },
  fuse: { attempt: 18_000, total: 30_000 },
  script: { attempt: 22_000, total: 35_000 },
  ask: { attempt: 9_000, total: 15_000 },
}

/* Whispers (anonymous shopper question log) */
export const WhisperLogRequest = z.object({
  productId: z.string().min(1).max(80),
  question: z.string().min(1).max(500),
  answer: z.string().max(600).optional(),
  language: z.string().min(2).max(16),
  topicId: z.string().max(60).optional(),
})
export type WhisperLogRequest = z.infer<typeof WhisperLogRequest>
export const WhisperLogResponse = z.object({ stored: z.boolean(), id: z.string().optional() })
export type WhisperLogResponse = z.infer<typeof WhisperLogResponse>
export const WhisperListResponse = z.object({
  productId: z.string(),
  whispers: z.array(Whisper),
  count: z.number().int().nonnegative(),
  truncated: z.boolean(),
})
export type WhisperListResponse = z.infer<typeof WhisperListResponse>

/** GET /health — booleans only, never keys. */
export const HealthResponse = z.object({
  ok: z.boolean(),
  service: z.string(),
  contractVersion: z.number().int(),
  /** 'live' iff at least one provider key is configured; otherwise every task is answered by the offline spirit */
  mode: z.enum(['live', 'offline']),
  /** nebius is optional so a Worker deployed before the Nebius fallback still parses */
  providers: z.object({ gemini: z.boolean(), anthropic: z.boolean(), nebius: z.boolean().optional() }),
  storage: z.object({
    cache: z.enum(['kv', 'memory']),
    rateLimit: z.enum(['kv', 'memory']),
    whispers: z.enum(['kv', 'memory']),
  }),
  /** true when GET /whispers requires a bearer token */
  whispersReadProtected: z.boolean(),
  promptVersions: z.record(z.string(), z.string()),
})
export type HealthResponse = z.infer<typeof HealthResponse>

/* ───────────────────────── Shareable reels (F31, docs/06 §7.10) ───────────────────────── */
// A reel becomes public only when its creator presses Share. Everything in ReelShareInput is shown on the public
// page `/r/:reelId`, next to the video. Nothing else about the creature, product or device is uploaded.

/** hard cap on one uploaded reel (bytes); the Worker enforces it, the browser checks it first */
export const REEL_MAX_BYTES = 25 * 1024 * 1024

/** unguessable public id: 128 random bits as base64url (22 chars) */
export const ReelId = z.string().regex(/^[A-Za-z0-9_-]{22}$/)

export const ReelShareInput = z.object({
  creatureName: z.string().trim().min(1).max(60),
  personality: PersonalityId,
  caption: z.string().trim().max(300),
  format: ReelFormat,
  hookStyle: HookStyle,
  language: Language,
  /** shown on the page when the reel was made under Brand Possession */
  brandName: z.string().trim().min(1).max(60).optional(),
  /** a reel built from demo creatures or sample data; the public page labels it */
  isDemo: z.boolean(),
})
export type ReelShareInput = z.infer<typeof ReelShareInput>

export const ReelShareMeta = ReelShareInput.extend({
  id: ReelId,
  createdAt: z.string(),
  bytes: z.number().int().positive(),
})
export type ReelShareMeta = z.infer<typeof ReelShareMeta>

/** POST /reels/upload data. `deleteToken` is shown once: keep it to unshare the reel later. */
export const ReelShareResult = z.object({ reel: ReelShareMeta, path: z.string(), deleteToken: z.string().min(20).max(64) })
export type ReelShareResult = z.infer<typeof ReelShareResult>

/** view = the public page was opened, play = its video started. Counts are attention, never sales. */
export const REEL_EVENTS = ['view', 'play'] as const
export const ReelEvent = z.enum(REEL_EVENTS)
export type ReelEvent = z.infer<typeof ReelEvent>
export const ReelEventRequest = z.object({ type: ReelEvent })

/** GET /reels/stats data: per format and hook style, from shared links of non-demo reels (Reels That Learn, F53) */
export const ReelStats = z.object({
  combos: z.array(
    z.object({ format: ReelFormat, hookStyle: HookStyle, impressions: z.number().int().min(0), plays: z.number().int().min(0) }),
  ),
  note: z.string(),
})
export type ReelStats = z.infer<typeof ReelStats>

/* ───────────────────────── Published creatures (Haunt shelf) ─────────────────────────
 * A creature made on one device opens on another phone only after its owner presses "Publish to the shelf".
 * Everything in PublishedCreatureInput plus the cut-out picture becomes public behind an unguessable id
 * (worker/src/publish, R2 only). Nothing else about the creature, product, camera or device is uploaded.
 */

/** the cut-out picture: PNG or WebP, at most 2 MB (the browser re-encodes it to fit) */
export const PUBLISH_IMAGE_MAX_BYTES = 2 * 1024 * 1024
export const PUBLISH_IMAGE_TYPES = ['image/png', 'image/webp'] as const
/** at most this many verified label facts go on the shelf */
export const PUBLISH_MAX_FACTS = 12

/** unguessable public id: 128 random bits as base64url (22 chars). It is what the printed QR carries. */
export const PublishedId = z.string().regex(/^[A-Za-z0-9_-]{22}$/)

export const PublishedCreatureInput = z.object({
  /** the owner's product id (opaque), so questions asked on a shelf copy reach the owner's Whispers */
  productId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(1).max(60),
  personalityCardId: PersonalityId,
  catchphrase: z.string().trim().max(140).optional(),
  sliders: Sliders,
  voiceConfig: VoiceConfig,
  appearance: CreatureAppearance,
  cursedVariant: z.boolean().default(false),
  product: z.object({
    name: z.string().trim().min(1).max(80),
    category: z.string().trim().min(1).max(60),
    colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(6),
    cutoutSize: z.object({ w: z.number().int().min(1).max(4096), h: z.number().int().min(1).max(4096) }),
    faceAnchor: FaceAnchor,
    /** only facts the owner ticked, and only verified ones */
    facts: z.array(ProductFact.extend({ verified: z.literal(true) })).max(PUBLISH_MAX_FACTS),
  }),
})
export type PublishedCreatureInput = z.infer<typeof PublishedCreatureInput>

export const PublishedCreature = PublishedCreatureInput.extend({
  id: PublishedId,
  createdAt: z.string(),
  image: z.object({ contentType: z.enum(PUBLISH_IMAGE_TYPES), bytes: z.number().int().positive().max(PUBLISH_IMAGE_MAX_BYTES) }),
})
export type PublishedCreature = z.infer<typeof PublishedCreature>

/** POST /publish data. `deleteToken` is shown once: keep it to unpublish later. */
export const PublishResult = z.object({ creature: PublishedCreature, path: z.string(), deleteToken: z.string().min(20).max(64) })
export type PublishResult = z.infer<typeof PublishResult>
