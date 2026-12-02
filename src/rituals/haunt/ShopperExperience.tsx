/**
 * What a shopper sees after scanning the QR (F32 + F34 + F35). The owner view embeds the SAME component in a phone
 * frame with `mode="preview"` (no iframe, no mock; nothing is logged in preview).
 *
 * Flow: asleep > (Just talk) product page | (Show me on the package) camera rationale > device probe > target
 * (cached or compiled here, with real progress) > AR session with the creature anchored to the label.
 * Every failure lands on the product page with the reason as text; Q&A and voice keep working without a camera.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CameraOff, Film, ScanSearch } from 'lucide-react'
import { motion } from 'motion/react'
import type { BrandProfile, Creature, ImageRef, Language, Product } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { Chip } from '@/components/ui/Chip'
import { ErrorState } from '@/components/ui/ErrorState'
import { Panel } from '@/components/ui/Panel'
import { PermissionState } from '@/components/ui/PermissionState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { useMediaQuery } from '@/components/ui/hooks'
import { StickerButton } from '@/components/ui/StickerButton'
import { decideArMode, detectCapabilities } from '@/engine/ar/fallback'
import { classifyDevice, readDeviceEnv } from '@/engine/ar/camera'
import { LABEL_SIZES } from '@/engine/ar/labelKit'
import type { CompileProgress } from '@/engine/ar/target'
import type { ArEvent, ArPlacement, CameraFailureKind } from '@/engine/ar/types'
import { useSfx } from '@/engine/audio'
import { bumpPossession } from '@/state/possession'
import { haptics } from '@/engine/audio/haptics'
import { useCrypt } from '@/state/crypt'
import { useMidnight, useReducedMotion, useSession } from '@/state/session'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { cn } from '@/lib/utils'
import { duration, ease } from '@/styles/motion'
import {
  HAUNT_FIT,
  NOT_TRACKING_LABEL,
  defaultHoldUpSubject,
  groundedFacts,
  hauntDefaultPlacement,
  modeCopy,
  readConsent,
  trackingCopy,
  writeConsent,
  type Consent,
  type HoldUpSubject,
  type HudTone,
} from './lib'
import { prepareTarget, readLabelKits, readStoredTarget, type LabelKit } from './target'
import { HoldUpCaption, HoldUpCard, HoldUpFrame, holdUpMessage, useHoldUpGuide } from './HoldUpGuide'
import { TalkPanel } from './TalkPanel'
import { useAsk } from './useAsk'
import { lastAsked, useWhisperBack } from './useWhisperBack'
import { MemoryControls } from './WhisperBack'
import type { ArStatus } from './ArStage'

const ArStage = lazy(() => import('./ArStage'))

type Flow =
  | { kind: 'asleep' }
  | { kind: 'page'; note?: string; /** the note reports a camera failure: offer "Check again" */ retryCamera?: boolean }
  | { kind: 'rationale' }
  | { kind: 'probing' }
  | { kind: 'compiling'; progress: CompileProgress | null }
  | {
      kind: 'ar'
      arMode: 'track'
      target: ImageRef
      attempt: number
      facing: Facing
      desktopWebcam: boolean
      kit: LabelKit | null
      /** Sample feed: the kit's label picture, rendered on this device in place of the camera (sampleFeed.ts) */
      sample?: ImageRef
    }
  /** camera overlay, NOT tracking (the tracker is unavailable here); `note` says why */
  | { kind: 'ar'; arMode: 'passthrough'; attempt: number; note: string; facing: Facing }

type Facing = 'environment' | 'user'

const COMPILE_STEPS = ['Reading the label', 'Finding features to lock onto', 'Building the tracking map', 'Packing the target']
const compileStep = (p: CompileProgress | null) =>
  !p ? 0 : p.stage === 'finalising' || p.stage === 'done' ? 3 : p.stage === 'compiling' ? (p.percent < 55 ? 1 : 2) : 0
const START_STEPS = ['Opening the camera', 'Loading the tracker', 'Warming up the GPU']
const CAMERA_KINDS = new Set<string>(['denied', 'dismissed', 'not-found', 'in-use', 'overconstrained', 'aborted', 'unsupported', 'insecure-context', 'unknown'])
const ENGINE_KINDS = new Set<string>(['engine-load-failed', 'engine-init-failed', 'target-invalid'])
const IDLE_AR: ArStatus = { state: 'idle', hint: null, error: null, foundCount: 0, starting: true }

export interface ShopperExperienceProps {
  creature: Creature
  product: Product
  brand: BrandProfile | null
  mode: 'shopper' | 'preview'
  placement: ArPlacement
  /** true while the placement is the default: the session fits the creature to the real tracked label (HAUNT_FIT) */
  fit?: boolean
  /** a shelf copy fetched from the Worker: this device never keeps its product (no Crypt row; the tracking target stays in settings) */
  remote?: boolean
  className?: string
}

export function ShopperExperience({ creature, product, brand, mode, placement, fit, remote = false, className }: ShopperExperienceProps) {
  const preview = mode === 'preview'
  const [flow, setFlow] = useState<Flow>({ kind: 'asleep' })
  const [ar, setAr] = useState<ArStatus>(IDLE_AR)
  const [language, setLanguage] = useState<Language>(creature.voiceConfig.language)
  const [consent, setConsentState] = useState<Consent>(() => (preview ? 'unset' : readConsent()))
  const cameraFailure = useRef<CameraFailureKind | undefined>(undefined)
  const engineFailed = useRef(false)
  const compileCtl = useRef<AbortController | null>(null)
  const upsertProduct = useCrypt((s) => s.upsertProduct)
  const muted = useSession((s) => s.muted)
  const reducedMotion = useReducedMotion()
  const midnight = useMidnight()
  const play = useSfx()
  const facts = groundedFacts(product)
  const ask = useAsk({ creature, product, brand, language, preview })
  // Whisper Back (F51): a real shopper's last question for this product, kept on this device only after an opt-in
  const wb = useWhisperBack(product.id, !preview)
  const name = creature.name
  const personality = getPersonality(creature.personalityCardId)
  // a phone screen frames the product closer: on a narrow stage it otherwise floats in empty dark
  const phone = useMediaQuery('(max-width: 767px)')
  // Hold It Up: a laptop webcam (feature 110). The real decision comes from decideArMode when the camera opens.
  const [desktop] = useState(() => classifyDevice(readDeviceEnv()) === 'desktop')
  const [kits, setKits] = useState<LabelKit[] | null>(null)
  const [subject, setSubject] = useState<HoldUpSubject | null>(null)
  const chosen: HoldUpSubject = subject ?? defaultHoldUpSubject({ desktopWebcam: desktop, labels: (kits ?? []).map((k) => k.size) })
  const lockedOnce = useRef(false)
  /** Judge's Path: Haunt ticks once, and only when the ritual really ran (a lock, or a camera stream in overlay mode). */
  const hauntTicked = useRef(false)
  const tickHaunt = useCallback(() => {
    if (!preview || hauntTicked.current) return
    hauntTicked.current = true
    bumpPossession('haunt')
  }, [preview])

  const [focusAskKey, setFocusAskKey] = useState(0)
  const [creatureReady, setCreatureReady] = useState(false)
  const stopRef = useRef<HTMLButtonElement>(null)

  const toPage = useCallback((note?: string, retryCamera?: boolean) => {
    compileCtl.current?.abort()
    setFlow({ kind: 'page', note, retryCamera })
    setAr(IDLE_AR)
    setFocusAskKey((k) => k + 1) // the camera UI unmounts: focus returns to the question box, never to <body>
  }, [])

  // a hidden tab releases the camera (the session is single-use; "Show me" starts a fresh one)
  useEffect(() => {
    if (flow.kind !== 'ar') return
    const onHide = () => document.hidden && toPage('Camera stopped while this tab was hidden. Press "Show me on the package" to start it again.')
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [flow.kind, toPage])
  useEffect(() => () => compileCtl.current?.abort(), [])

  const wake = () => {
    play('eyeOpen')
    haptics.buzz('wake') // feature 111: silent when muted, no-op without the Vibration API
    setFlow({ kind: 'page' })
    setFocusAskKey((k) => k + 1)
  }

  const showMe = () => {
    void import('./ArStage') // warm the chunk while the shopper reads the rationale
    if (kits === null) readLabelKits(product, creature.id).then(setKits).catch(() => setKits([]))
    setFlow({ kind: 'rationale' })
  }
  // the label kits are small (a manifest + local records); read them when idle so the sample-feed path is ready
  useEffect(() => {
    let live = true
    const run = () => readLabelKits(product, creature.id).then((k) => live && setKits((prev) => prev ?? k)).catch(() => live && setKits((prev) => prev ?? []))
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void }
    const id = w.requestIdleCallback ? w.requestIdleCallback(() => void run(), { timeout: 2000 }) : window.setTimeout(() => void run(), 300)
    return () => {
      live = false
      if (w.cancelIdleCallback) w.cancelIdleCallback(id)
      else window.clearTimeout(id)
    }
  }, [product, creature.id])

  const openCamera = async () => {
    setFlow({ kind: 'probing' })
    lockedOnce.current = false
    const caps = await detectCapabilities({ hasTrackingTarget: true, cameraFailure: cameraFailure.current, engineFailed: engineFailed.current })
    const decision = decideArMode(caps)
    const facing = decision.camera.facing
    if (decision.mode === 'camera-overlay') return overlay(decision.message, facing)
    if (decision.mode !== 'ar') return toPage(modeCopy(decision, name), Boolean(cameraFailure.current))
    const ar = { facing, desktopWebcam: decision.camera.desktopWebcam }
    // a Haunted Label Kit ships its own compiled target: no compile, and the tracker learns exactly what is printed
    const kit = chosen === 'package' ? null : ((kits ?? []).find((k) => `label-${k.size}` === chosen) ?? null)
    if (kit) {
      setAr(IDLE_AR)
      return setFlow({ kind: 'ar', arMode: 'track', target: kit.mind, attempt: 0, kit, ...ar })
    }
    let stored = await readStoredTarget(product).catch(() => null)
    if (!stored) {
      const c = new AbortController()
      compileCtl.current = c
      setFlow({ kind: 'compiling', progress: null })
      try {
        stored = await prepareTarget(product, {
          signal: c.signal,
          onProgress: (p) => setFlow((f) => (f.kind === 'compiling' ? { kind: 'compiling', progress: p } : f)),
          persistProduct: remote ? undefined : upsertProduct,
        })
      } catch (e) {
        if (c.signal.aborted) return setFlow({ kind: 'rationale' })
        play('uiError')
        engineFailed.current = true
        return overlay(`${e instanceof Error ? e.message : 'The tracking target could not be prepared.'} ${name} is shown over the camera, NOT tracking the packaging.`, facing)
      }
      if (c.signal.aborted) return
    }
    setAr(IDLE_AR)
    setFlow({ kind: 'ar', arMode: 'track', target: stored.ref, attempt: 0, kit: null, ...ar })
  }

  /** Sample feed: the same tracker locks onto the kit's label, rendered on this device (no camera; labelled). */
  const sampleKit = kits?.[0] ?? null
  const watchSample = () => {
    if (!sampleKit) return
    lockedOnce.current = false
    setAr(IDLE_AR)
    setFlow({ kind: 'ar', arMode: 'track', target: sampleKit.mind, attempt: 0, kit: sampleKit, sample: sampleKit.png, facing: 'environment', desktopWebcam: false })
  }
  const checkCameraAgain = () => {
    cameraFailure.current = undefined
    void openCamera()
  }

  /** the camera with the creature in front of it, labelled NOT tracking (AR.md 1.1 camera-overlay) */
  const overlay = (note: string, facing: Facing = 'environment') => {
    setAr(IDLE_AR)
    setFlow({ kind: 'ar', arMode: 'passthrough', attempt: 0, note, facing })
  }

  const retryAr = () => {
    setAr(IDLE_AR)
    lockedOnce.current = false
    setFlow((f) => (f.kind === 'ar' ? { ...f, attempt: f.attempt + 1 } : f))
  }

  const onArEvent = useCallback(
    (e: ArEvent) => {
      if (e.type === 'found') {
        play('scanPing')
        // the creature wakes on the package: one buzz for the first lock of a session, not for every re-lock
        if (!lockedOnce.current) haptics.buzz('lock')
        lockedOnce.current = true
        tickHaunt()
      } else if (e.type === 'error') {
        play('uiError')
        if (CAMERA_KINDS.has(e.error.kind)) cameraFailure.current = e.error.kind as CameraFailureKind
        if (ENGINE_KINDS.has(e.error.kind)) engineFailed.current = true
      }
    },
    [play, tickHaunt],
  )
  const onArStatus = useCallback(
    (s: ArStatus) => {
      setAr(s)
      // camera-overlay: the creature over a running camera (labelled NOT tracking) still counts, a failed start does not
      if (s.state === 'passthrough') tickHaunt()
    },
    [tickHaunt],
  )

  const setConsent = (c: Exclude<Consent, 'unset'>) => {
    setConsentState(c)
    if (!preview) writeConsent(c)
  }

  const inAr = flow.kind === 'ar'
  const sample = flow.kind === 'ar' && flow.arMode === 'track' ? flow.sample : undefined
  const demo = product.isDemo || creature.isDemo
  // focus follows the camera UI: Stop camera is the one control that stays while the camera runs
  const arAttempt = flow.kind === 'ar' ? flow.attempt : -1
  useEffect(() => {
    if (arAttempt >= 0) stopRef.current?.focus({ preventScroll: true })
  }, [arAttempt, flow.kind])
  const overlayMode = flow.kind === 'ar' && flow.arMode === 'passthrough'
  /** the candle pool flickers once the creature is awake, never with reduced motion */
  const flicker = flow.kind !== 'asleep' && !reducedMotion
  const hud = inAr ? trackingCopy(ar.state, ar.hint, name) : null
  const statusText =
    flow.kind === 'asleep'
      ? 'Asleep on the shelf'
      : inAr
        ? ar.state === 'tracking'
          ? sample
            ? 'Locked on'
            : 'Locked on'
          : ar.state === 'passthrough'
            ? NOT_TRACKING_LABEL
            : ar.state === 'lost'
            ? 'Tracking lost'
            : ar.state === 'error'
              ? 'Camera stopped'
              : ar.state === 'searching'
                ? sample
                  ? 'Finding the sample label'
                  : 'Looking for the label'
                : 'Camera starting'
        : flow.kind === 'rationale' || flow.kind === 'probing' || flow.kind === 'compiling'
          ? 'Getting the camera ready'
          : 'Awake. Camera off'
  const statusTone: HudTone = flow.kind === 'asleep' ? 'neutral' : hud ? hud.tone : 'violet'
  const loadingStep = ar.state === 'requesting-camera' || (ar.starting && ar.state === 'idle') ? 0 : ar.state === 'loading-engine' ? 1 : ar.state === 'warming-up' ? 2 : -1

  const arError = inAr && ar.state === 'error' ? ar.error : null
  const keepChatting = { label: 'Keep chatting', onClick: () => toPage() }
  const holdUp = flow.kind === 'ar' && flow.arMode === 'track' && flow.desktopWebcam ? flow : null
  const guideOn = Boolean(holdUp) && !arError && loadingStep < 0
  const holdGuide = useHoldUpGuide(guideOn, ar.state)
  const holdAspect = holdUp?.kit
    ? holdUp.kit.info
      ? holdUp.kit.info.width / holdUp.kit.info.height
      : LABEL_SIZES[holdUp.kit.size].widthPx / LABEL_SIZES[holdUp.kit.size].heightPx
    : product.cutoutSize.w / product.cutoutSize.h
  const holdText = holdUp ? holdUpMessage(holdGuide.guide, holdUp.kit ? 'label' : 'package', product) : ''
  const subjectChoice = kits && kits.length > 0 && (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-small font-semibold text-bone">What will you point the camera at?</legend>
      <RadioGroup value={chosen} onValueChange={(v) => setSubject(v as HoldUpSubject)} className="gap-2">
        {[{ id: 'package' as const, label: `The ${product.name} package` }, ...kits.map((k) => ({ id: `label-${k.size}` as const, label: `Haunted label, ${LABEL_SIZES[k.size].name}` }))].map((o) => (
          <label key={o.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-slab px-3 py-2 text-small text-bone has-[[data-state=checked]]:border-violet">
            <RadioGroupItem value={o.id} aria-label={o.label} />
            <span>
              {o.label}
              {o.id !== 'package' && <span className="block text-micro text-ash">Printed, or open on a phone screen</span>}
            </span>
          </label>
        ))}
      </RadioGroup>
    </fieldset>
  )

  const wakeActions =
    flow.kind === 'asleep' ? (
      <div className="space-y-2">
        <div className="grid gap-2 @md:grid-cols-[1.5fr_1fr]">
          <StickerButton variant={preview ? 'secondary' : 'primary'} size="lg" block icon={<ScanSearch strokeWidth={1.75} />} onClick={showMe}>
            Show me on the package
          </StickerButton>
          <StickerButton variant="ghost" size="lg" block onClick={wake}>
            Just talk
          </StickerButton>
        </div>
        {sampleKit && (
          <StickerButton variant="ghost" size="sm" block icon={<Film strokeWidth={1.75} />} onClick={watchSample} className="min-h-11">
            No package? Try a sample label
          </StickerButton>
        )}
      </div>
    ) : undefined

  const hudText = !hud
    ? ''
    : overlayMode && flow.kind === 'ar' && flow.arMode === 'passthrough'
      ? flow.note
      : sample && ar.state !== 'tracking'
        ? `Sample feed: the ${product.name} label drawn on this device, not your camera. The tracker is finding it.`
        : hud.text
  // on a Haunted Label (printed or the sample feed) the default pop-up is laid out for the LABEL's shape, not the package's:
  // the package-shaped offset would stand the creature below a shorter label. An owner-tuned placement is kept as is.
  const trackKit = flow.kind === 'ar' && flow.arMode === 'track' ? flow.kit : null
  const kitAspect = trackKit ? (trackKit.info ? trackKit.info.width / trackKit.info.height : LABEL_SIZES[trackKit.size].widthPx / LABEL_SIZES[trackKit.size].heightPx) : 0
  const useKitLayout = Boolean(trackKit) && (fit || Boolean(sample))
  const creatureAspect = product.cutoutSize.w / product.cutoutSize.h
  const arPlacement = useMemo(
    () => (useKitLayout && kitAspect > 0 ? hauntDefaultPlacement(creatureAspect, kitAspect) : placement),
    [useKitLayout, kitAspect, creatureAspect, placement],
  )
  /** the wide shopper page sets the name as a poster title across the top of the stage (not in AR, not in the phone preview) */
  const poster = !preview && !inAr
  const srStatus = `${(hud ? hud.text : statusText).replace(/[.…\s]+$/, '')}.`

  return (
    <section
      aria-label={preview ? `Shopper preview of ${name}` : undefined}
      data-stage={inAr ? 'ar' : 'product-page'}
      data-ar-state={inAr ? ar.state : 'off'}
      data-ar-source={sample ? 'sample-feed' : inAr ? 'camera' : undefined}
      data-consent={preview ? 'preview' : consent}
      className={cn('@container relative isolate flex flex-col overflow-hidden bg-void', className)}
    >
      <div className="flex min-h-0 flex-1 flex-col @4xl:grid @4xl:grid-cols-[7fr_5fr]">
        {/* ── stage: the package and its creature. It keeps a height floor, so the creature never shrinks to make room for captions ── */}
        <div className="relative min-h-[max(16rem,46%)] flex-1 overflow-hidden @4xl:h-full @4xl:min-h-0">
          {inAr ? (
            <Suspense fallback={<RitualLoader className="absolute inset-0 m-auto h-fit" size="sm" label="Loading the tracker…" />}>
              <ArStage
                creature={creature}
                product={product}
                mode={flow.arMode}
                target={flow.arMode === 'track' ? flow.target : undefined}
                sample={sample}
                onSampleError={(m) => toPage(`${m} Nothing else changed; ask away.`)}
                attempt={flow.attempt}
                facing={flow.facing}
                onGlare={guideOn ? holdGuide.onGlare : undefined}
                onTargetSize={guideOn ? holdGuide.onTargetSize : undefined}
                placement={arPlacement}
                fit={fit || useKitLayout ? HAUNT_FIT : undefined}
                getSpeech={ask.getSpeech}
                emotion={ask.emotion}
                cursed={midnight || creature.cursedVariant}
                reducedMotion={reducedMotion}
                onStatus={onArStatus}
                onEvent={onArEvent}
                className="absolute inset-0 bg-void"
              />
            </Suspense>
          ) : (
            <>
              {/* the shelf the product sleeps on, lit by one low candle pool (environment only, no glow on the product) */}
              <div aria-hidden className="absolute inset-x-0 bottom-0 h-[14%] border-t-2 border-slab bg-crypt" />
              {/* the room's light is a state cue: dim while the creature sleeps, up when it wakes (opacity on the wrapper only) */}
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                initial={false}
                animate={{ opacity: flow.kind === 'asleep' ? 0.45 : 1 }}
                transition={{ duration: duration.section, ease: ease.out }}
              >
                {/* one soft spotlight from above, falling onto the shelf */}
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_30%_96%_at_50%_0%,color-mix(in_oklab,var(--color-bone)_13%,transparent),transparent_72%)]" />
                {/* where that light lands: a pale pool on the shelf behind the product */}
                <div className="absolute inset-x-[20%] bottom-[6%] h-[16%] bg-[radial-gradient(ellipse_50%_50%_at_50%_55%,color-mix(in_oklab,var(--color-bone)_10%,transparent),transparent_70%)]" />
                {/* the candle pool flickers only while awake, never with reduced motion (Motion owns this element's opacity) */}
                <motion.div
                  className="absolute inset-x-[8%] bottom-[2%] h-[38%]"
                  initial={false}
                  animate={flicker ? { opacity: [1, 0.86, 0.97, 0.9, 1] } : { opacity: 1 }}
                  transition={flicker ? { duration: 3.6, repeat: Infinity, ease: 'linear' } : { duration: 0 }}
                >
                  <div className="h-full w-full bg-[radial-gradient(ellipse_50%_42%_at_50%_100%,color-mix(in_oklab,var(--color-candy)_16%,transparent),transparent_72%)] midnight:opacity-60" />
                </motion.div>
              </motion.div>
              {/* the edges fall away into the dark; the centre (the product) stays clear */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_78%_72%_at_50%_46%,transparent_52%,color-mix(in_oklab,var(--color-void)_88%,transparent)_100%)]"
              />
              {/* awake on a narrow stage: the way-back buttons sit at the bottom, so the product stands above them, never under them */}
              <div className={cn('absolute inset-x-0 top-14 bottom-[3%]', flow.kind === 'page' && 'bottom-16 @4xl:bottom-[3%]')}>
                <CreatureStage
                  creature={creature}
                  product={product}
                  speech={ask.speech}
                  emotion={ask.emotion}
                  sleeping={flow.kind === 'asleep'}
                  // Never feed a `pokeKey` prop from here: CreatureStage re-pokes on every pokeKey change, so it looped forever (React #185).
                  onPoke={() => {
                    play('poke')
                    if (preview) bumpPossession('poke')
                    if (flow.kind === 'asleep') wake()
                  }}
                  onReady={() => setCreatureReady(true)}
                  quality={preview ? 'low' : 'high'}
                  framing={{ align: 0.12, zoom: preview ? 1.35 : phone ? 1.12 : 1.05 }}
                  className="h-full w-full"
                />
              </div>
              {!creatureReady && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <RitualLoader size="sm" label="Waking the creature…" />
                </div>
              )}
            </>
          )}

          {/* top-left identity + status (top-right stays free for the session controls) */}
          <div className={cn('pointer-events-none absolute top-3 left-3 flex flex-col items-start gap-1.5', preview ? 'right-3' : 'right-36 @4xl:right-3', poster && '@4xl:top-7 @4xl:left-7')}>
            {!preview && <h1 className="sr-only">Haunted packaging: {product.name}</h1>}
            {/* the wide shopper page sets the name as a poster title here, with its spirit line under it */}
            <p className={cn('flex max-w-full items-start gap-2 font-display text-heading leading-none text-bone', inAr && 'w-fit rounded-control bg-void/90 px-2 py-1.5', poster && '@4xl:max-w-[70%] @4xl:text-display @4xl:leading-[0.95]')}>
              <Sigil name="mark" size={22} className={cn('shrink-0 text-ecto', poster && '@4xl:mt-2 @4xl:size-8')} aria-hidden />
              <span className="line-clamp-2 min-w-0">{name}</span>
            </p>
            {poster && (
              <p aria-hidden="true" className="hidden max-w-[62ch] text-small text-ash @4xl:mb-1 @4xl:block">
                the {personality.name} spirit of {product.name}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip size="sm" tone={statusTone} variant={inAr ? 'solid' : 'soft'}>
                {statusText}
              </Chip>
              {demo && !preview && <DemoTag />}
              {sample && (
                <Chip size="sm" tone="bone" variant="solid">
                  Sample feed, not your camera
                </Chip>
              )}
            </div>
            <span className="sr-only" role="status">
              {`${name}, the ${personality.name} spirit of ${product.name}. ${srStatus}`}
            </span>
          </div>

          {/* searching reticle: frames where the label should be; gone the moment the creature locks on. Inset below the status chips. */}
          {inAr && !holdUp && (ar.state === 'searching' || ar.state === 'lost') && (
            <div aria-hidden className="pointer-events-none absolute inset-[26%_14%_18%] animate-pulse motion-off:animate-none">
              {['top-0 left-0 border-t-4 border-l-4', 'top-0 right-0 border-t-4 border-r-4', 'bottom-0 left-0 border-b-4 border-l-4', 'right-0 bottom-0 border-r-4 border-b-4'].map((c) => (
                <span key={c} className={cn('absolute size-8 rounded-stamp', ar.state === 'lost' ? 'border-candy' : 'border-violet', c)} />
              ))}
            </div>
          )}

          {guideOn && holdUp && (
            <>
              <HoldUpFrame aspect={holdAspect} guide={holdGuide.guide} />
              {holdGuide.guide !== 'locked' && <HoldUpCard kit={holdUp.kit} product={product} className="absolute top-20 right-3 hidden @2xl:block" />}
              <div className="absolute inset-x-3 bottom-17">
                <HoldUpCaption guide={holdGuide.guide} text={holdText} />
              </div>
            </>
          )}

          {/* once locked, the status chip says so and the caption steps aside so it never covers the creature's face */}
          {inAr && hud && !arError && loadingStep < 0 && !guideOn && ar.state !== 'tracking' && (
            <p
              aria-live="polite"
              data-not-tracking={overlayMode ? 'true' : undefined}
              className={cn(
                'absolute inset-x-3 bottom-17 rounded-control border bg-void/90 px-3 py-2 text-small text-bone',
                overlayMode ? 'border-candy/70' : 'border-bone/20',
              )}
            >
              {hudText}
            </p>
          )}

          {inAr && !arError && (
            // a visible text label (no tooltip): focus lands here when the camera starts, and a focus tooltip would cover the caption
            <StickerButton ref={stopRef} size="sm" variant="secondary" icon={<CameraOff strokeWidth={1.75} />} onClick={() => toPage()} className="absolute right-3 bottom-3 min-h-11">
              Stop camera
            </StickerButton>
          )}

          {inAr && !arError && loadingStep >= 0 && (
            <Overlay clearShell={!preview}>
              <RitualLoader
                size="sm"
                steps={sample ? ['Drawing the sample label', START_STEPS[1], START_STEPS[2]] : START_STEPS}
                activeStep={loadingStep}
                label={sample ? 'Starting the tracker on the sample label…' : trackingCopy(ar.state === 'idle' ? 'requesting-camera' : ar.state, null, name).text}
              />
            </Overlay>
          )}

          {arError &&
            (arError.kind === 'denied' || arError.kind === 'insecure-context' ? (
              <Overlay clearShell={!preview}>
                <PermissionState
                  device="camera"
                  status={arError.kind === 'denied' ? 'denied' : 'insecure'}
                  onRequest={arError.kind === 'denied' ? retryAr : undefined}
                  fallback={keepChatting}
                  className="max-w-md"
                />
              </Overlay>
            ) : (
              <Overlay clearShell={!preview}>
                <ErrorState
                  title="The tracker could not start."
                  whatFailed={arError.message}
                  dataSafe="Nothing was recorded or uploaded."
                  onRetry={arError.canRetry ? retryAr : undefined}
                  secondaryAction={
                    <span className="flex flex-wrap gap-2">
                      {!overlayMode && !sample && ENGINE_KINDS.has(arError.kind) && (
                        <StickerButton
                          variant="secondary"
                          size="sm"
                          className="min-h-11"
                          onClick={() => overlay(`${arError.message} ${name} is shown over the camera, NOT tracking the packaging.`, flow.kind === 'ar' ? flow.facing : 'environment')}
                        >
                          Camera without tracking
                        </StickerButton>
                      )}
                      <StickerButton variant="ghost" size="sm" className="min-h-11" onClick={() => toPage()}>
                        Keep chatting
                      </StickerButton>
                    </span>
                  }
                  code={arError.kind}
                  className="max-w-md"
                />
              </Overlay>
            ))}

          {flow.kind === 'rationale' && (
            <Overlay clearShell={!preview}>
              <Panel
                variant="plain"
                className="max-w-md space-y-3 shadow-lift"
                role="dialog"
                aria-labelledby="haunt-cam-title"
                aria-modal="false"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    toPage()
                  }
                }}
              >
                <p id="haunt-cam-title" className="flex items-center gap-2 font-sans text-heading font-semibold text-bone">
                  <Sigil name="haunt" size={24} className="text-violet" aria-hidden />
                  {name} lives on the package
                </p>
                <p className="text-small text-bone/85">
                  {desktop
                    ? `Hold the ${product.name} label up to your webcam (a label on your phone screen works too) and ${name} climbs onto it.`
                    : `Point your camera at the ${product.name} label and ${name} climbs onto it.`}{' '}
                  The video stays on this {preview || desktop ? 'device' : 'phone'}: nothing is recorded or uploaded. Only the text of your questions leaves, to get an
                  answer.
                </p>
                {subjectChoice}
                <div className="flex flex-wrap gap-2">
                  <StickerButton variant={preview ? 'secondary' : 'primary'} onClick={() => void openCamera()} autoFocus className="min-h-11">
                    Open the camera
                  </StickerButton>
                  <StickerButton variant="ghost" onClick={() => toPage()} className="min-h-11">
                    Keep chatting
                  </StickerButton>
                </div>
                {sampleKit && (
                  <div className="border-t border-slab pt-3">
                    <StickerButton variant="ghost" size="sm" icon={<Film strokeWidth={1.75} />} onClick={watchSample} className="min-h-11">
                      No label nearby? Try the sample feed
                    </StickerButton>
                    <p className="text-micro text-ash">The printed label, drawn on this device in place of the camera. The same tracker locks onto it live.</p>
                  </div>
                )}
              </Panel>
            </Overlay>
          )}

          {flow.kind === 'probing' && (
            <Overlay clearShell={!preview}>
              <RitualLoader size="sm" label="Checking this device…" />
            </Overlay>
          )}

          {flow.kind === 'compiling' && (
            <Overlay clearShell={!preview}>
              <Panel variant="plain" className="w-full max-w-md space-y-3 shadow-lift">
                <RitualLoader
                  size="sm"
                  layout="inline"
                  steps={COMPILE_STEPS}
                  activeStep={compileStep(flow.progress)}
                  progress={flow.progress ? flow.progress.percent / 100 : undefined}
                  label="Teaching the tracker this label"
                  detail="First time on this device. It can take 10 to 30 seconds."
                />
                <StickerButton size="sm" variant="ghost" className="min-h-11" onClick={() => compileCtl.current?.abort()}>
                  Cancel
                </StickerButton>
              </Panel>
            </Overlay>
          )}

          {/* awake on the page: the way back to the package (the wake actions are gone once the creature is up) */}
          {flow.kind === 'page' && (
            // wide: stacked on the right of the shelf so they never meet the poster title on the left
            <div className="absolute right-3 bottom-3 flex flex-wrap justify-end gap-2 @4xl:flex-col @4xl:items-end">
              {sampleKit && (
                <StickerButton size="sm" variant="ghost" icon={<Film strokeWidth={1.75} />} className="min-h-11 bg-void/80" onClick={watchSample}>
                  Sample label
                </StickerButton>
              )}
              <StickerButton size="sm" variant="secondary" icon={<ScanSearch strokeWidth={1.75} />} className="min-h-11" onClick={showMe}>
                Show me on the package
              </StickerButton>
            </div>
          )}

          {/* a camera or tracker note sits at the top of the stage, never over the product */}
          {flow.kind === 'page' && flow.note && (
            <div role="status" className={cn('absolute inset-x-3 rounded-control border border-candy/50 bg-void/90 px-3 py-2 text-small text-bone', preview ? 'top-24' : 'top-24 @4xl:top-28')}>
              <p>{flow.note}</p>
              {(flow.retryCamera || sampleKit) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {flow.retryCamera && (
                    <StickerButton size="sm" variant="secondary" className="min-h-11" onClick={checkCameraAgain}>
                      Check again
                    </StickerButton>
                  )}
                  {sampleKit && (
                    <StickerButton size="sm" variant="ghost" icon={<Film strokeWidth={1.75} />} className="min-h-11" onClick={watchSample}>
                      Try the sample feed
                    </StickerButton>
                  )}
                </div>
              )}
            </div>
          )}

          {/* wide page: the Whisper Back opt-in sits on the shelf, because the talk column is full there (a phone keeps it in the dock and its sheet).
              While the returning-shopper greeting shows, its own Forget button is the one to use. */}
          {!inAr && !preview && !(ask.lines.length === 0 && wb.last) && (
            <MemoryControls wb={wb} justAsked={lastAsked(ask.lines)} className="absolute bottom-6 left-7 hidden w-[min(15rem,30%)] @4xl:block" />
          )}
        </div>

        {/* ── talk: captions + ask bar ── */}
        <div
          className={cn(
            'relative z-10 flex min-h-0 shrink flex-col overflow-y-auto overscroll-contain border-t-2 border-slab bg-crypt px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] @4xl:h-full @4xl:overflow-y-auto @4xl:border-t-0 @4xl:border-l-2 @4xl:p-6',
            !preview && '@4xl:pt-20',
            // the camera dialog needs the whole phone screen: the dock steps aside until the camera opens or is declined (last, so it wins the merge)
            (flow.kind === 'rationale' || flow.kind === 'compiling') && 'hidden @4xl:flex',
          )}
        >
          <TalkPanel
            creature={creature}
            product={product}
            facts={facts}
            preview={preview}
            ask={ask}
            language={language}
            onLanguage={setLanguage}
            consent={consent}
            onConsent={setConsent}
            muted={muted}
            wakeActions={wakeActions}
            focusAskKey={focusAskKey}
            onWake={wake}
            wb={wb}
          />
        </div>
      </div>
    </section>
  )
}

/** `clearShell`: on the bare shopper route the shell's floating controls sit top-right, so the overlay starts below them. */
function Overlay({ children, clearShell }: { children: ReactNode; clearShell?: boolean }) {
  return (
    <div className={cn('absolute inset-0 z-10 grid place-items-center overflow-y-auto bg-void/85 p-4', clearShell && 'pt-20 @4xl:pt-4')}>
      {children}
    </div>
  )
}
