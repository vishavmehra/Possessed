/**
 * Unleash controller: brief -> 3 spirit.script calls (one per hook) -> guarded script -> ONE ReelPlan that feeds both
 * the preview and the exporter -> soundtrack mix -> validated MP4/WebM -> Dexie. Plain React state; the page passes
 * the returned object to its panels. Every async path is cancel-safe (StrictMode, creature switch, unmount).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { requiresHumanApproval } from '@shared/guardrails'
import type { Newborn } from '@shared/offline/script'
import { HOOK_STYLES, ReelScript, type Creature, type HookStyle, type Language, type Product, type ReelFormat, type ReelShareInput, type SpiritMode } from '@shared/schemas'
import { db, newId, nowIso, putBlob, type ReelRecord } from '@/services/db'
import { loadImage } from '@/services/images'
import { spirit, SpiritError } from '@/services/spirit'
import { bumpPossession } from '@/state/possession'
import { useMidnight, useSession } from '@/state/session'
import { renderMusicBed, useSfx, type MusicMood } from '@/engine/audio'
import {
  buildReelPlan,
  checkExportSupport,
  createStubCreatureRenderer,
  exportReel,
  mixReelAudio,
  ReelExportError,
  renderFrame,
  type ExportErrorCode,
  type ExportProgress,
  type ExportResult,
  type ExportSupport,
  type ReelBrand,
  type ReelCreatureSlot,
  type ReelPlan,
} from '@/engine/reel'
import { createReelSlots } from '@/engine/reel/slots'
import { renderReelDialogue, type ReelDialogueResult } from '@/engine/reel'
import { createSpeech, stopAllSpeech, useHdVoice, voiceFor, voiceRecordingAvailability, type VoiceHandle } from '@/engine/voice'
import { ensureBrandsLoaded, getBrandKit, resolveBrandFor, toReelBrand, useBrands } from '@/rituals/brand/brandStore'
import { cardFor } from './formats'
import { useBrandLogo } from './useBrandLogo'
import { saveReview, shareInputFor, useReelPost } from './reelPost'
import { startReview } from './review'
import {
  applyFixLines,
  composeBrief,
  EMPTY_BRIEF,
  factsOf,
  graftHook,
  guardScript,
  reelFileName,
  sampleScript,
  scriptRequestFor,
  setLine,
  shapeFusionScript,
  voiceIdentity,
  voiceKey,
  type AudioParts,
  type BriefFields,
  type GuardCtx,
  type IncomingBrief,
  type LineKey,
  exportGate,
  shouldReport,
} from './reelOps'

export interface Entry {
  creature: Creature
  product: Product
}

export type VariantState =
  | { status: 'pending' }
  | { status: 'ready'; data: ReelScript; mode: SpiritMode; reason?: string }
  | { status: 'error'; message: string }
export type Variants = Record<HookStyle, VariantState | null>
const NO_VARIANTS: Variants = { question: null, shock: null, joke: null }

export type Mood = MusicMood | 'score' | 'off'
export interface Sound {
  mood: Mood
  voice: number
  music: number
  sfx: number
}

export type MixState = { status: 'idle' } | { status: 'mixing' } | { status: 'ready'; buffer: AudioBuffer; /** what is audible in this mix (a part at 0% is not) */ parts: AudioParts } | { status: 'error'; message: string }
export type ExportState =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null; startedAt: number }
  | { status: 'done'; result: ExportResult; url: string; fileName: string; warning?: string; /** object URL of the saved poster frame, when one was drawn */ posterUrl?: string; /** db.reels id of this file */ reelId: string; /** what was mixed into the file's track */ audioParts: AudioParts | null }
  | { status: 'error'; code: ExportErrorCode; message: string }

/** The spoken track of the file (feature 91): recorded through the Kokoro HD voice, never substituted. */
export type VoiceTrack =
  | { status: 'idle' }
  | { status: 'checking'; key: string }
  | { status: 'unavailable'; key: string; reason: 'language' | 'hd-off'; message: string }
  | { status: 'recording'; key: string; done: number; total: number }
  | { status: 'ready'; key: string; result: ReelDialogueResult }
  | { status: 'cancelled'; key: string }
  | { status: 'error'; key: string; message: string }

export interface Hearing {
  index: number
  status: 'generating' | 'playing' | 'done' | 'error'
  label?: string
}

interface Written {
  format: ReelFormat
  rivalId: string | null
  language: Language
}

interface DraftExtras {
  v: 1
  variants: Partial<Record<HookStyle, { data: ReelScript; mode: SpiritMode; reason?: string }>>
  written: Written
  brief: BriefFields
  sound: Sound
  rewritten: LineKey[]
}

export const QUALITY = { hd: { w: 1080, h: 1920, label: '1080 x 1920' }, sd: { w: 720, h: 1280, label: '720 x 1280' } } as const
export type Quality = keyof typeof QUALITY

/** joins one voice identity per cast member into a single memo dependency */
const VOICE_SEP = '\u0001'
const extrasKey = (id: string) => `unleash:reel:${id}`
const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)
/** The creature's own voice, built exactly as Haunt builds it (useAsk): tuned VoiceConfig + slider-shaped options; a cursed variant always speaks in its Midnight voice. */
const creatureVoice = (c: Creature, language: Language, midnight: boolean) => {
  const { options } = voiceFor(c.personalityCardId, language, { sliders: c.sliders, midnight: midnight || c.cursedVariant })
  return { config: { ...c.voiceConfig, language }, options }
}

async function thumbnailOf(plan: ReelPlan): Promise<Blob | null> {
  try {
    const c = document.createElement('canvas')
    c.width = 270
    c.height = 480
    const ctx = c.getContext('2d')
    if (!ctx) return null
    renderFrame(ctx, (plan.timeline.hook.startMs + plan.timeline.hook.endMs) / 2, plan)
    return await new Promise((r) => c.toBlob((b) => r(b), 'image/png'))
  } catch {
    return null
  }
}

async function stubSlots(entries: Entry[]): Promise<ReelCreatureSlot[]> {
  return Promise.all(
    entries.map(async ({ creature, product }) => ({
      id: creature.id,
      name: creature.name,
      accent: creature.appearance.accent,
      personality: creature.personalityCardId,
      renderer: createStubCreatureRenderer({
        image: await loadImage(product.cutout).catch(() => null),
        imageSize: product.cutoutSize,
        faceAnchor: product.faceAnchor,
        accent: creature.appearance.accent,
        accessories: creature.appearance.accessories,
      }),
    })),
  )
}

export function useUnleash(o: {
  main: Entry
  rival: Entry | null
  /** the two parents of a fused star, when both are still in the Crypt (memoised by the page); Fusion Birth only */
  parents?: [Entry, Entry] | null
  format: ReelFormat
  mobile: boolean
  /** a brief handed over from Whispers (router state, already parsed); starts a fresh draft */
  incoming?: IncomingBrief | null
  onRestore: (d: { format: ReelFormat; rivalId: string | null }) => void
  onWritten?: () => void
  onExported?: () => void
  /** take the person to the brand review of the exported file (Export tab) */
  onReview?: () => void
}) {
  const { main, rival, format } = o
  const incoming = o.incoming ?? null
  const fix = incoming?.lines && format === 'customer_qa' ? incoming.lines : null
  const cb = useRef(o)
  cb.current = o
  const play = useSfx()
  const muted = useSession((s) => s.muted)
  const midnight = useMidnight()

  /* ───────── brand (Brand screen store; profile + local kit) ───────── */
  const brands = useBrands((s) => s.brands)
  const kits = useBrands((s) => s.kits)
  const activeId = useBrands((s) => s.activeId)
  useEffect(() => {
    void ensureBrandsLoaded().catch(() => undefined)
  }, [])
  const { brand, kit } = useMemo(() => {
    const b = resolveBrandFor(main.product)
    return { brand: b, kit: b ? getBrandKit(b.id) : undefined }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [main.product, brands, kits, activeId])
  const needsApproval = requiresHumanApproval(brand, 'reel') || (!!fix && incoming?.requiresApproval === true)
  // the kit's logo, decoded once; until it has (or when it fails) the reel draws the wordmark and export waits (blockedReason)
  const { logo: brandLogo, pending: logoPending } = useBrandLogo(brand ? kit?.logo?.blobId : undefined)
  const baseBrand: ReelBrand = useMemo(
    () =>
      brand
        ? { ...toReelBrand(brand, kit), logo: brandLogo }
        : { name: main.product.name, tagline: main.product.isDemo ? 'A fictional lab product' : main.creature.isFusion ? 'A fictional fusion concept' : undefined },
    [brand, kit, main.product, main.creature.isFusion, brandLogo],
  )

  /* ───────── inputs ───────── */
  const defaultLanguage: Language = incoming?.language ?? main.creature.voiceConfig.language ?? kit?.language ?? 'en'
  const [brief, setBrief] = useState<BriefFields>(EMPTY_BRIEF)
  const [language, setLanguage] = useState<Language>(defaultLanguage)
  const [sound, setSound] = useState<Sound>({ mood: midnight ? 'cursed' : cardFor(format).mood, voice: 100, music: 30, sfx: 50 })
  const [quality, setQuality] = useState<Quality>(o.mobile ? 'sd' : 'hd')
  const [preferWebm, setPreferWebm] = useState(false)
  const activeRival = format === 'roast_battle' && rival ? rival : null
  /** Fusion Birth: the star is a Stitch result. Its parents (when both are still in the Crypt) share the table until the seam closes. */
  const fusionReel = format === 'fusion_birth' && main.creature.isFusion
  const parents = fusionReel ? (o.parents ?? null) : null
  /** every creature the reel can show, in speaker order: [main, rival?] or Fusion Birth [parent A, parent B, newborn] / [newborn] */
  const cast = useMemo<Entry[]>(() => (fusionReel ? [...(parents ?? []), main] : [main, ...(activeRival ? [activeRival] : [])]), [fusionReel, parents, main, activeRival])
  const [concept, setConcept] = useState<{ tagline?: string; pitch?: string } | null>(null)
  useEffect(() => {
    setConcept(null)
    if (!fusionReel) return
    let alive = true
    void db.fusions
      .filter((f) => f.resultingCreatureId === main.creature.id)
      .first()
      .then((f) => alive && setConcept(f ? { tagline: f.concept.tagline, pitch: f.concept.pitch } : null))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [fusionReel, main.creature.id])
  /** the newborn of a Fusion Birth: named by the creature, described by the stored concept (no concept = no tagline) */
  const newborn = useMemo<Newborn | undefined>(
    () => (fusionReel ? { name: main.creature.name, tagline: concept?.tagline, pitch: concept?.pitch ?? main.product.identity.likelyUse } : undefined),
    [fusionReel, main.creature.name, main.product.identity.likelyUse, concept],
  )
  /* ───────── script ───────── */
  const [variants, setVariants] = useState<Variants>(NO_VARIANTS)
  const [script, setScript] = useState<ReelScript | null>(null)
  const [rewritten, setRewritten] = useState<LineKey[]>([])
  const [written, setWritten] = useState<Written | null>(null)
  const [writing, setWriting] = useState(false)
  const [writeError, setWriteError] = useState<string | null>(null)
  const [briefError, setBriefError] = useState<string | null>(null)
  const [briefFlags, setBriefFlags] = useState<string[]>([])
  const [restored, setRestored] = useState(false)
  const writingRef = useRef(false)
  const abortWrite = useRef<AbortController | null>(null)
  const draftId = useRef<string | null>(null)
  /** a hook picked from Reels That Learn before the reel is written */
  const preferHook = useRef<HookStyle | null>(null)

  const guardCtx: GuardCtx = useMemo(
    () => ({ facts: factsOf(main.product, activeRival?.product), brand, language: script?.language ?? language }),
    [main.product, activeRival?.product, brand, script?.language, language],
  )

  const stale =
    !!script && !!written && (written.format !== format || written.rivalId !== (activeRival?.creature.id ?? null) || written.language !== language)

  // restore the latest draft for this creature (reload keeps script, edits, hooks, sound, approval)
  useEffect(() => {
    let alive = true
    setRestored(false)
    draftId.current = null
    setScript(null)
    setVariants(NO_VARIANTS)
    setWritten(null)
    setRewritten([])
    // a brief handed over from Whispers starts a fresh reel (its draft is saved as soon as it is written)
    if (incoming) {
      setRestored(true)
      return
    }
    void (async () => {
      try {
        const drafts = (await db.reels.where('status').equals('draft').toArray()).filter((r) => r.creatureIds[0] === main.creature.id)
        const d = drafts.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
        if (!d || !alive) return
        const parsed = ReelScript.safeParse(d.script)
        if (!parsed.success) return
        const x = (await db.settings.get(extrasKey(d.id)))?.value as DraftExtras | undefined
        if (!alive) return
        draftId.current = d.id
        setScript(parsed.data)
        if (x?.v === 1) {
          const v: Variants = { ...NO_VARIANTS }
          for (const h of HOOK_STYLES) {
            const s = x.variants[h]
            if (s && ReelScript.safeParse(s.data).success) v[h] = { status: 'ready', ...s }
          }
          setVariants(v)
          setWritten(x.written)
          setBrief({ ...EMPTY_BRIEF, ...x.brief })
          setSound(x.sound)
          setRewritten(x.rewritten)
          setLanguage(x.written.language)
        } else setWritten({ format: d.format, rivalId: d.creatureIds[1] ?? null, language: parsed.data.language })
        cb.current.onRestore({ format: d.format, rivalId: d.creatureIds[1] ?? null })
      } catch {
        /* IndexedDB unavailable (private window): start fresh */
      } finally {
        if (alive) setRestored(true)
      }
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [main.creature.id])

  // autosave the draft 600 ms after any change
  useEffect(() => {
    if (!restored || !script || !written) return
    const t = window.setTimeout(() => {
      const id = (draftId.current ??= newId('reel'))
      const rec: ReelRecord = {
        id,
        creatureIds: [main.creature.id, ...(written.rivalId ? [written.rivalId] : [])],
        format: script.format,
        hookStyle: script.hookStyle,
        script,
        status: 'draft',
        createdAt: nowIso(),
      }
      const vs: DraftExtras['variants'] = {}
      for (const h of HOOK_STYLES) {
        const v = variants[h]
        if (v?.status === 'ready') vs[h] = { data: v.data, mode: v.mode, reason: v.reason }
      }
      const extras: DraftExtras = { v: 1, variants: vs, written, brief, sound, rewritten }
      void db
        .transaction('rw', db.reels, db.settings, async () => {
          await db.reels.put(rec)
          await db.settings.put({ key: extrasKey(id), value: extras })
        })
        .catch(() => undefined)
    }, 600)
    return () => window.clearTimeout(t)
  }, [restored, script, written, variants, brief, sound, rewritten, main.creature.id])

  const shape = useCallback(
    (h: HookStyle, data: ReelScript) => (fix ? applyFixLines(data, fix, { ownHook: h !== 'question' }) : fusionReel ? shapeFusionScript(data, !!parents) : data),
    [fix, fusionReel, parents],
  )

  const write = useCallback(async () => {
    if (writingRef.current) return
    abortWrite.current?.abort()
    const ac = new AbortController()
    abortWrite.current = ac
    writingRef.current = true
    const { text: briefText, flags } = composeBrief(brief, incoming?.text)
    setBriefFlags(flags)
    setBriefError(null)
    setWriteError(null)
    setWriting(true)
    setVariants({ question: { status: 'pending' }, shock: { status: 'pending' }, joke: { status: 'pending' } })
    play('summonWhoosh')
    const req = scriptRequestFor(cast, { format, hookStyle: 'question', language, brief: briefText, brand, newborn })
    let invalid = false
    let landed = 0
    const results = await Promise.all(
      HOOK_STYLES.map(async (h) => {
        try {
          const r0 = await spirit.script({ ...req, hookStyle: h }, { signal: ac.signal })
          if (ac.signal.aborted) return null
          const r = { ...r0, data: shape(h, r0.data) }
          setVariants((v) => ({ ...v, [h]: { status: 'ready', data: r.data, mode: r.mode, reason: r.fallbackReason } }))
          play('stitchTick', { pitch: 1 + 0.15 * landed++ })
          return r
        } catch (e) {
          if (e instanceof SpiritError && e.code === 'ABORTED') return null
          if (e instanceof SpiritError && e.code === 'INVALID_INPUT') invalid = true
          setVariants((v) => ({ ...v, [h]: { status: 'error', message: errMsg(e, 'Could not write this hook.') } }))
          return null
        }
      }),
    )
    if (ac.signal.aborted) return
    writingRef.current = false
    setWriting(false)
    const byStyle = (h: HookStyle) => results[HOOK_STYLES.indexOf(h)] ?? null
    const chosenStyle = preferHook.current ?? script?.hookStyle ?? 'question'
    preferHook.current = null
    const base = byStyle('question') ?? byStyle('shock') ?? byStyle('joke')
    if (!base) {
      if (invalid) setBriefError('That brief could not be used. Shorten it and try again.')
      else setWriteError('The spirit could not write this reel. Try again.')
      play('uiError')
      return
    }
    const chosen = byStyle(chosenStyle) ?? base
    let s = graftHook(base.data, chosen.data)
    const cta = brief.cta.trim() || kit?.cta
    if (cta) s = { ...s, callToAction: cta.slice(0, 80) }
    const g = guardScript(s, { ...guardCtx, language })
    setScript(g.script)
    setRewritten(g.rewritten)
    setWritten({ format, rivalId: activeRival?.creature.id ?? null, language })
    setSound((x) => (x.mood === cardFor(written?.format ?? format).mood ? { ...x, mood: midnight ? 'cursed' : cardFor(format).mood } : x))
    cb.current.onWritten?.()
  }, [brief, incoming?.text, shape, cast, newborn, activeRival, format, language, brand, kit, guardCtx, script?.hookStyle, midnight, written?.format, play])

  const retryHook = useCallback(
    async (h: HookStyle) => {
      if (!script) return
      setVariants((v) => ({ ...v, [h]: { status: 'pending' } }))
      try {
        const r = await spirit.script(
          scriptRequestFor(cast, { format: script.format, hookStyle: h, language: script.language, brief: composeBrief(brief, incoming?.text).text, brand, newborn }),
        )
        setVariants((v) => ({ ...v, [h]: { status: 'ready', data: shape(h, r.data), mode: r.mode, reason: r.fallbackReason } }))
      } catch (e) {
        setVariants((v) => ({ ...v, [h]: { status: 'error', message: errMsg(e, 'Could not write this hook.') } }))
      }
    },
    [script, cast, newborn, brief, incoming?.text, shape, brand],
  )

  const chooseHook = useCallback(
    (h: HookStyle) => {
      const v = variants[h]
      if (!script || v?.status !== 'ready' || script.hookStyle === h) return
      const g = guardScript(graftHook(script, v.data), guardCtx)
      const opening: LineKey[] = ['hook', 'scene:0', 'caption']
      setScript(g.script)
      setRewritten((r) => [...new Set([...r.filter((k) => !opening.includes(k)), ...g.rewritten])])
      play('cardFlip')
    },
    [variants, script, guardCtx, play],
  )

  /** the whole guarded script each hook variant would produce (the reel deck draws its posters from them) */
  const variantScripts = useMemo(() => {
    const out: Record<HookStyle, ReelScript | null> = { question: null, shock: null, joke: null }
    for (const h of HOOK_STYLES) {
      const v = variants[h]
      if (script && v?.status === 'ready') out[h] = script.hookStyle === h ? script : guardScript(graftHook(script, v.data), guardCtx).script
    }
    return out
  }, [variants, script, guardCtx])
  const variantScript = useCallback((h: HookStyle): ReelScript | null => variantScripts[h], [variantScripts])

  const editLine = useCallback(
    (key: LineKey, text: string) => {
      if (!script) return
      const r = setLine(script, key, text, guardCtx)
      setScript(r.script)
      setRewritten((x) => (r.rewritten ? [...new Set([...x, key])] : x.filter((k) => k !== key)))
    },
    [script, guardCtx],
  )

  /* ───────── creature slots (real WebGL renderer, honest 2D fallback) ───────── */
  const [slots, setSlots] = useState<{ slots: ReelCreatureSlot[]; kind: 'real' | 'stub' } | null>(null)
  const slotKey = cast.map((e) => e.creature.id).join('|')
  useEffect(() => {
    let alive = true
    let dispose: (() => void) | null = null
    setSlots(null)
    const entries = cast
    void (async () => {
      let made: { slots: ReelCreatureSlot[]; kind: 'real' | 'stub' }
      try {
        const r = await createReelSlots(entries)
        made = { slots: r.slots, kind: 'real' }
        dispose = r.dispose
      } catch {
        const s = await stubSlots(entries)
        made = { slots: s, kind: 'stub' }
        dispose = () => s.forEach((x) => x.renderer.dispose())
      }
      if (!alive) return dispose()
      setSlots(made)
    })()
    return () => {
      alive = false
      dispose?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotKey])

  /* ───────── voiced reel: record every line through the Kokoro HD voice (no substitute audio, ever) ───────── */
  const hdOptedIn = useHdVoice((s) => s.optedIn)
  const [voice, setVoice] = useState<VoiceTrack>({ status: 'idle' })
  const [voiceNonce, setVoiceNonce] = useState(0)
  const abortVoice = useRef<AbortController | null>(null)
  const cancelledKey = useRef<string | null>(null)
  const speakerOf = useCallback((speaker: number) => cast[speaker] ?? main, [cast, main])
  const castVoices = cast.map((e) => voiceIdentity(e.creature)).join(VOICE_SEP)
  const vKey = useMemo(() => (script ? voiceKey(script, castVoices.split(VOICE_SEP), midnight) : null), [script, castVoices, midnight])
  useEffect(() => {
    abortVoice.current?.abort()
    abortVoice.current = null
    if (!script || !vKey) {
      setVoice({ status: 'idle' })
      return
    }
    if (cancelledKey.current === vKey) {
      setVoice({ status: 'cancelled', key: vKey })
      return
    }
    cancelledKey.current = null
    const ac = new AbortController()
    abortVoice.current = ac
    const key = vKey
    const s = script
    setVoice((v) => (v.status === 'ready' && v.key === key ? v : { status: 'checking', key }))
    // edits commit on blur; a short settle keeps a burst of edits to one recording pass
    const t = window.setTimeout(async () => {
      try {
        const check = await voiceRecordingAvailability(s.language)
        if (ac.signal.aborted) return
        if (!check.ok) {
          setVoice({ status: 'unavailable', key, reason: check.reason, message: check.message })
          return
        }
        const result = await renderReelDialogue(
          s,
          (scene) => {
            return creatureVoice(speakerOf(scene.speaker).creature, s.language, midnight)
          },
          {
            signal: ac.signal,
            onProgress: (p) => !ac.signal.aborted && setVoice({ status: 'recording', key, done: p.done, total: p.total }),
          },
        )
        if (!ac.signal.aborted) setVoice({ status: 'ready', key, result })
      } catch (e) {
        if (ac.signal.aborted || (e instanceof Error && e.name === 'AbortError')) return
        setVoice({ status: 'error', key, message: errMsg(e, 'The HD voice stopped.') })
      }
    }, 500)
    return () => {
      window.clearTimeout(t)
      ac.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vKey, hdOptedIn, voiceNonce])

  const cancelVoice = useCallback(() => {
    if (!vKey) return
    cancelledKey.current = vKey
    abortVoice.current?.abort()
    abortVoice.current = null
    setVoice({ status: 'cancelled', key: vKey })
  }, [vKey])
  const recordVoice = useCallback(() => {
    cancelledKey.current = null
    setVoiceNonce((n) => n + 1)
  }, [])

  const dialogueRaw = ((): { clips: ReelDialogueResult['clips'] | undefined; reason: string | null } => {
    if (!vKey || voice.status === 'idle' || !('key' in voice) || voice.key !== vKey) return { clips: undefined, reason: null }
    if (voice.status === 'ready') return { clips: voice.result.clips, reason: voice.result.reason }
    if (voice.status === 'unavailable') return { clips: undefined, reason: voice.message }
    if (voice.status === 'cancelled') return { clips: undefined, reason: 'voice recording was stopped' }
    if (voice.status === 'error') return { clips: undefined, reason: 'the HD voice failed to record the lines' }
    return { clips: undefined, reason: null }
  })()
  // keyed on the VALUES, so a voice status step that changes nothing the file hears (checking, recording progress)
  // keeps the plan, the preview playhead and the soundtrack mix untouched
  const dialogue = useMemo(() => dialogueRaw, [dialogueRaw.clips, dialogueRaw.reason]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ───────── the ONE scene description (preview + export) ───────── */
  const plan = useMemo<ReelPlan | null>(() => {
    if (!script || !slots) return null
    try {
      return buildReelPlan(script, slots.slots, {
        brand: { ...baseBrand, cta: script.callToAction || baseBrand.cta },
        cursed: midnight,
        dialogue: dialogue.clips,
        dialogueUnavailableReason: dialogue.reason,
      })
    } catch {
      return null
    }
  }, [script, slots, baseBrand, midnight, dialogue])

  // before a script exists the stage still plays: the offline template for this creature, labelled "Sample", never exported
  const samplePlan = useMemo<ReelPlan | null>(() => {
    if (script || !slots) return null
    const s0 = sampleScript(scriptRequestFor(cast, { format, hookStyle: 'question', language, brand, newborn }), guardCtx)
    const s = s0 && fix ? guardScript(applyFixLines(s0, fix), guardCtx).script : s0
    if (!s) return null
    try {
      return buildReelPlan(s, slots.slots, { brand: { ...baseBrand, cta: s.callToAction || baseBrand.cta }, cursed: midnight })
    } catch {
      return null
    }
  }, [script, slots, cast, newborn, format, language, brand, guardCtx, baseBrand, midnight, fix])

  /* ───────── soundtrack ───────── */
  const [mix, setMix] = useState<MixState>({ status: 'idle' })
  const [mixNonce, setMixNonce] = useState(0)
  const mixSeq = useRef(0)
  const beds = useRef(new Map<string, AudioBuffer>())
  useEffect(() => {
    const seq = ++mixSeq.current
    if (!plan) {
      setMix({ status: 'idle' })
      return
    }
    setMix({ status: 'mixing' })
    const t = window.setTimeout(async () => {
      try {
        const seconds = plan.timeline.totalMs / 1000
        let bed: AudioBuffer | null = null
        if (sound.mood !== 'off' && sound.mood !== 'score') {
          const key = `${sound.mood}|${plan.seed}|${seconds.toFixed(2)}`
          bed = beds.current.get(key) ?? (await renderMusicBed(sound.mood, seconds, { seed: plan.seed }))
          if (beds.current.size > 4) beds.current.clear()
          beds.current.set(key, bed)
        }
        const m = await mixReelAudio(plan, {
          musicBed: bed,
          includeMusic: sound.mood !== 'off',
          voiceVolume: sound.voice / 100,
          musicVolume: sound.music / 100,
          sfxVolume: sound.sfx / 100,
        })
        const parts: AudioParts = { voice: m.hasDialogue && sound.voice > 0, music: sound.mood !== 'off' && sound.music > 0, sfx: sound.sfx > 0 && m.schedule.sfx.length > 0 }
        if (seq === mixSeq.current) setMix({ status: 'ready', buffer: m.buffer, parts })
      } catch (e) {
        if (seq === mixSeq.current) setMix({ status: 'error', message: errMsg(e, 'mix failed') })
      }
    }, 400)
    return () => window.clearTimeout(t)
  }, [plan, sound, mixNonce])

  /* ───────── export ───────── */
  const [support, setSupport] = useState<ExportSupport | null>(null)
  const [exp, setExp] = useState<ExportState>({ status: 'idle' })
  const [encodeFails, setEncodeFails] = useState(0)
  const abortExport = useRef<AbortController | null>(null)
  const lastReport = useRef<{ at: number; stage: ExportProgress['stage'] } | null>(null)
  const urlRef = useRef<string | null>(null)
  const q = QUALITY[quality]
  const posterRef = useRef<string | null>(null)
  const revoke = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    if (posterRef.current) URL.revokeObjectURL(posterRef.current)
    urlRef.current = null
    posterRef.current = null
  }

  useEffect(() => {
    let alive = true
    setSupport(null)
    void checkExportSupport({ width: q.w, height: q.h, preferWebm }).then((s) => alive && setSupport(s))
    return () => {
      alive = false
    }
  }, [q.w, q.h, preferWebm])

  // a finished file belongs to the plan and the size that made it: any edit, or another size, returns the panel to idle
  // (the file stays in Saved reels). Without the size in the deps a 720 file stayed on screen after picking 1080 and the
  // Export button never came back, so a second size meant rewriting the reel.
  useEffect(() => {
    setExp((e) => {
      if (e.status !== 'done' && e.status !== 'error') return e
      revoke()
      return { status: 'idle' }
    })
  }, [plan, q.w, q.h])

  const running = exp.status === 'running'
  const gate = exportGate({ script: !!script, stale, plan: !!plan, logoPending, voice: voice.status, mix: mix.status, support, running })
  const blockedReason = gate.reason
  // Export pressed during a wait (above all the HD voice, minutes on a CPU) is kept and starts by itself when the wait
  // ends; a dropped press looked like an export that never finished
  const [exportQueued, setExportQueued] = useState(false)

  const startExport = useCallback(async () => {
    if (blockedReason || !plan || !script) return
    revoke()
    play('leverClunk')
    const ac = new AbortController()
    abortExport.current = ac
    setExp({ status: 'running', progress: null, startedAt: performance.now() })
    lastReport.current = null
    const id = newId('reel')
    const base = {
      id,
      creatureIds: [main.creature.id, ...(written?.rivalId ? [written.rivalId] : [])],
      format: script.format,
      hookStyle: script.hookStyle,
      script,
      createdAt: nowIso(),
    }
    await db.reels.put({ ...base, status: 'generating' }).catch(() => undefined)
    try {
      const result = await exportReel(plan, {
        signal: ac.signal,
        width: q.w,
        height: q.h,
        preferWebm,
        audio: mix.status === 'ready' ? mix.buffer : null,
        // the whole page re-renders on every progress event: at most ~7 per second keeps the UI responsive while frames encode
        onProgress: (progress) => {
          if (abortExport.current !== ac || !shouldReport(progress, lastReport.current, performance.now())) return
          lastReport.current = { at: performance.now(), stage: progress.stage }
          setExp((e) => (e.status === 'running' ? { ...e, progress } : e))
        },
      })
      if (abortExport.current !== ac) return
      if (ac.signal.aborted) throw new ReelExportError('cancelled', 'Export cancelled.')
      // success only for a validated, non-empty file whose type matches its extension
      if (!(result.blob.size > 0) || !result.validation.ok || !result.mimeType.includes(result.extension)) {
        throw new ReelExportError('invalid_output', result.validation.issues.join(' ') || 'The file did not validate.')
      }
      let warning: string | undefined
      const thumb = await thumbnailOf(plan)
      try {
        const videoBlobId = await putBlob(result.blob)
        const thumbnailBlobId = thumb ? await putBlob(thumb) : undefined
        await db.reels.put({ ...base, status: 'ready', videoBlobId, thumbnailBlobId })
        // brand approval (F55): the file lands as a draft; only an approved file is downloaded or shared
        if (needsApproval) await saveReview(id, startReview(nowIso()))
      } catch {
        warning = 'The file is fine, but it could not be saved on this device. Download it now.'
      }
      bumpPossession('reelExport')
      play('successChime')
      const url = URL.createObjectURL(result.blob)
      urlRef.current = url
      const posterUrl = thumb ? URL.createObjectURL(thumb) : undefined
      posterRef.current = posterUrl ?? null
      setEncodeFails(0)
      setExp({ status: 'done', reelId: id, result, url, posterUrl, warning, audioParts: mix.status === 'ready' ? mix.parts : null, fileName: reelFileName({ creature: main.creature.name, format: script.format, hook: script.hookStyle, ext: result.extension }) })
      cb.current.onExported?.()
    } catch (e) {
      if (abortExport.current !== ac) return
      const err = e instanceof ReelExportError ? e : null
      const code: ExportErrorCode = err?.code ?? 'encode_failed'
      if (code === 'cancelled') await db.reels.delete(id).catch(() => undefined)
      else {
        await db.reels.put({ ...base, status: 'failed' }).catch(() => undefined)
        play('uiError')
      }
      if (code === 'encode_failed') setEncodeFails((n) => n + 1)
      setExp({ status: 'error', code, message: errMsg(e, 'The encoder stopped.') })
    } finally {
      if (abortExport.current === ac) abortExport.current = null
    }
  }, [blockedReason, plan, script, play, main.creature, written?.rivalId, q.w, q.h, preferWebm, mix, needsApproval])

  const requestExport = useCallback(() => {
    if (!blockedReason) void startExport()
    else if (gate.waiting) setExportQueued(true)
  }, [blockedReason, gate.waiting, startExport])
  useEffect(() => {
    if (!exportQueued) return
    if (!blockedReason) {
      setExportQueued(false)
      // a voice that failed to record is the person's call (record again, or export with captions), not a silent voiceless file
      if (voice.status !== 'error') void startExport()
    } else if (!gate.waiting) setExportQueued(false) // the wait became a real block (settings changed, reel rewritten)
  }, [exportQueued, blockedReason, gate.waiting, startExport, voice.status])

  const cancelExport = useCallback(() => {
    setExportQueued(false)
    abortExport.current?.abort()
  }, [])
  const dismissExport = useCallback(() => {
    revoke()
    setExp({ status: 'idle' })
  }, [])

  /* ───────── after the file: brand review (F55) + public link (F31) ───────── */
  const post = useReelPost(exp.status === 'done' ? exp.reelId : null, needsApproval)
  // a fusion of demo parents is a demo reel, even though its own record is not flagged
  const isDemo = cast.some((e) => e.creature.isDemo || e.product.isDemo)
  const shareInput: ReelShareInput | null = useMemo(
    () => (script ? shareInputFor({ script, star: main.creature, demo: isDemo, brandName: brand?.name }) : null),
    [script, main.creature, isDemo, brand?.name],
  )

  /** Reels That Learn: take the recommended format and hook (the hook applies now if written, else on the next write) */
  const takeLearned = useCallback(
    (f: ReelFormat, h: HookStyle) => {
      if (script && f === script.format && !stale && variants[h]?.status === 'ready') chooseHook(h)
      else preferHook.current = h
    },
    [script, stale, variants, chooseHook],
  )

  /* ───────── saved reels ───────── */
  const [saved, setSaved] = useState<ReelRecord[] | null>(null)
  const refreshSaved = useCallback(async () => {
    try {
      const all = await db.reels.where('status').equals('ready').toArray()
      setSaved(all.filter((r) => r.creatureIds.includes(main.creature.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    } catch {
      setSaved([])
    }
  }, [main.creature.id])
  useEffect(() => {
    void refreshSaved()
  }, [refreshSaved, exp.status])

  /** returns false when the stored file is gone */
  const downloadSaved = useCallback(
    async (r: ReelRecord) => {
      const rec = r.videoBlobId ? await db.blobs.get(r.videoBlobId).catch(() => undefined) : undefined
      if (!rec) return false
      const ext = rec.mime.includes('webm') ? 'webm' : 'mp4'
      const url = URL.createObjectURL(rec.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = reelFileName({ creature: main.creature.name, format: r.format, hook: r.hookStyle, ext })
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
      return true
    },
    [main.creature.name],
  )

  /* ───────── "Hear it": live playback of one line (the file's voice is the recorded track above) ───────── */
  const [hearing, setHearing] = useState<Hearing | null>(null)
  const voiceRef = useRef<VoiceHandle | null>(null)
  const hear = useCallback(
    async (index: number) => {
      const scene = script?.scenes[index]
      if (!scene?.dialogue) return
      stopAllSpeech()
      voiceRef.current?.dispose()
      const who = speakerOf(scene.speaker)
      setHearing({ index, status: 'generating' })
      try {
        const v = creatureVoice(who.creature, script!.language, midnight)
        const h = await createSpeech(scene.dialogue, v.config, { ...v.options, muted })
        voiceRef.current = h
        setHearing({
          index,
          status: 'playing',
          label: h.engineId === 'silent' ? (muted ? 'Sound is muted. Captions only.' : (h.note ?? `No ${script!.language === 'en' ? 'English' : 'Hindi'} voice is installed here. Captions still work.`)) : `Playing: ${h.engineId}, ${h.syncQuality}`,
        })
        await h.play()
        setHearing((s) => (s?.index === index ? { ...s, status: 'done' } : s))
      } catch (e) {
        setHearing({ index, status: 'error', label: errMsg(e, 'No voice is available here. Captions still work.') })
      }
    },
    [script, speakerOf, muted, midnight],
  )

  // unmount: abort everything in flight, stop speech, revoke the file URL, drop late mixes
  useEffect(
    () => () => {
      abortWrite.current?.abort()
      abortExport.current?.abort()
      abortExport.current = null
      abortVoice.current?.abort()
      writingRef.current = false
      mixSeq.current++
      stopAllSpeech()
      voiceRef.current?.dispose()
      revoke()
    },
    [],
  )

  return {
    main,
    rival: activeRival,
    /** Fusion Birth: the two parents found in the Crypt (null = the newborn tells it alone), and the newborn */
    parents,
    newborn,
    cast,
    format,
    brand,
    kit,
    baseBrand,
    logoPending,
    needsApproval,
    brief,
    setBrief,
    briefError,
    briefFlags,
    language,
    setLanguage,
    defaultLanguage,
    // script
    variants,
    script,
    rewritten,
    stale,
    writing,
    writeError,
    write,
    retryHook,
    chooseHook,
    variantScript,
    editLine,
    // stage
    slots,
    plan,
    samplePlan,
    // sound
    sound,
    setSound,
    mix,
    remix: () => setMixNonce((n) => n + 1),
    hear,
    hearing,
    // voiced reel
    voice,
    cancelVoice,
    recordVoice,
    // Whispers hand-off
    incoming,
    fixLocked: !!fix,
    // export
    support,
    quality,
    setQuality,
    preferWebm,
    setPreferWebm,
    exp,
    encodeFails,
    blockedReason,
    /** the reason is a wait that ends by itself: a press now queues the export */
    exportWaiting: gate.waiting,
    exportQueued,
    requestExport,
    cancelExport,
    dismissExport,
    saved,
    downloadSaved,
    post,
    shareInput,
    isDemo,
    openReview: () => cb.current.onReview?.(),
    takeLearned,
  }
}

export type Unleash = ReturnType<typeof useUnleash>
