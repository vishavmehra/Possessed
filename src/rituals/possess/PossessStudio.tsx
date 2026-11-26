/**
 * Possession Studio (/possess/:creatureId). Focal point: the living creature, centre-left. Spirit deck left,
 * instruments right, conversation strip with captions under the stage. Mobile: stage + Tabs (Spirit, Voice, Talk).
 * Plan + acceptance criteria: docs/_screens/possess.md. Exactly one CreatureStage (one WebGL context) is mounted.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { getPersonality, defaultPersonalityForCategory, pickSampleLine } from '@shared/personalities'
import { PersonalityId, type Creature, type Emotion, type Language, type Product } from '@shared/schemas'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { GlitchText } from '@/components/ui/GlitchText'
import { useMediaQuery } from '@/components/ui/hooks'
import { StickerButton } from '@/components/ui/StickerButton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/Toaster'
import { useSfx } from '@/engine/audio'
import { cn } from '@/lib/utils'
import { bumpPossession, possessionEvents } from '@/state/possession'
import { useReducedMotion } from '@/state/session'
import { duration, gsapEase } from '@/styles/motion'
import { SpiritDeck } from './Deck'
import { useConversation, useCreatedCount, useDraft, useLanguageSupport, useVoiceChannel } from './hooks'
import { EMOTE_MS, LANGUAGE_LABEL, applyPersonality, changeLanguage, liveCaptionTurnId, presetLine, restorePreset, retune, setVoiceTrim, toggleAccessory, type Emote } from './logic'
import { FacePanel, OnwardBar, SaveChip, TemperamentPanel, VoicePanel } from './Panels'
import { Captions, EmoteRow, StageView, VoiceControls, VoiceTruth } from './Stage'
import { Composer, ConversationStarters, ReplyMode, SpeechPrivacyNote, SpiritLine, TranscriptLog } from './Talk'

/** how long a sealed Cursed card possesses the stage in preview */
const PREVIEW_MS = 4000
/** B2: crop in so the product (and its face) is the biggest living thing on screen; the cap may leave the frame */
const STAGE_FRAMING = { align: 0.32, zoom: 1.6 }
const MOBILE_FRAMING = { align: 0.45, zoom: 1.35 }

interface Override {
  key: string
  emotion?: Emotion
  sleeping?: boolean
}

export function PossessStudio({ initial, product }: { initial: Creature; product: Product }) {
  const { draft, get, patch, save, retry, flush } = useDraft(initial)
  const voice = useVoiceChannel(get)
  const talk = useConversation(get, product, voice)
  const created = useCreatedCount()
  const reduced = useReducedMotion()
  const play = useSfx()
  const desk3 = useMediaQuery('(min-width: 1400px)')
  const desk = useMediaQuery('(min-width: 1024px)')
  const tablet = useMediaQuery('(min-width: 768px)')
  // the expressions ride on the stage edge on every desktop (labelled stack when tall, icon pad when short),
  // so the stage takes the row they used to fill
  const tall = useMediaQuery('(min-height: 800px)')
  const emotesOnStage = desk

  const productAccent = product.identity.colors[0] ?? initial.appearance.accent
  const recommended = useMemo<PersonalityId>(() => {
    const p = PersonalityId.safeParse(product.identity.defaultPersonality)
    return p.success ? p.data : defaultPersonalityForCategory(product.category)
  }, [product])
  const preset = getPersonality(draft.personalityCardId)
  const support = useLanguageSupport(draft.voiceConfig.language, preset.voice.webSpeech.preferGender)

  const [showCursed, setShowCursed] = useState(initial.cursedVariant)
  const [override, setOverride] = useState<Override | null>(null)
  const [waking, setWaking] = useState(!reduced)
  const [pokeKey, setPokeKey] = useState(0)
  const [announce, setAnnounce] = useState('')
  const [pendingLang, setPendingLang] = useState<Language | null>(null)
  const [tab, setTab] = useState('talk')
  const [sideTab, setSideTab] = useState('spirit')
  const [typing, setTyping] = useState(false)
  const [spiritSection, setSpiritSection] = useState('deck')
  const [preview, setPreview] = useState<{ id: PersonalityId; creature: Creature } | null>(null)
  const previewTimer = useRef(0)
  const glitchTimer = useRef(0)
  const swapFrame = useRef(0)
  const titleRef = useRef<HTMLDivElement>(null)
  const quietPoke = useRef(false)
  const reactTimer = useRef(0)
  const stageWrap = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  /* ── life: wake on arrival, timed reactions ── */
  useEffect(() => {
    if (!waking) return
    const t = window.setTimeout(() => {
      setWaking(false)
      play('eyeOpen')
    }, 600)
    return () => window.clearTimeout(t)
  }, [waking, play])

  const react = useCallback((o: Override, ms: number) => {
    window.clearTimeout(reactTimer.current)
    setOverride(o)
    reactTimer.current = window.setTimeout(() => setOverride(null), ms)
  }, [])

  useEffect(() => {
    const el = stageWrap.current
    return () => {
      window.clearTimeout(reactTimer.current)
      window.clearTimeout(previewTimer.current)
      window.clearTimeout(glitchTimer.current)
      cancelAnimationFrame(swapFrame.current)
      if (el) gsap.killTweensOf(el)
    }
  }, [])

  useEffect(() => {
    // the shell sets the route title after children mount; refine it one frame later
    const id = requestAnimationFrame(() => (document.title = `${initial.name} · Possession Studio · Possessed`))
    return () => cancelAnimationFrame(id)
  }, [initial.name])

  const playing = voice.state === 'playing' || voice.state === 'paused'
  const emotion: Emotion | undefined = override?.emotion ?? (talk.thinking ? 'smug' : playing ? voice.line?.emotion : undefined)
  const sleeping = waking || Boolean(override?.sleeping)
  const busy = voice.state === 'generating'

  const onPoke = useCallback(() => {
    if (quietPoke.current) {
      quietPoke.current = false // programmatic reaction poke: no sound/meter double count
      return
    }
    play('poke')
    bumpPossession('poke')
  }, [play])

  /* ── possession glitch: the signature beat of a swap. Held for duration.glitch on the stage AND the name.
       GSAP owns the transforms; the colour split is CSS on [data-glitching]; reduced motion = opacity dip only. ── */
  /** (re)start the timer that clears the colour split */
  const holdGlitch = useCallback(() => {
    window.clearTimeout(glitchTimer.current)
    glitchTimer.current = window.setTimeout(() => {
      for (const el of [stageWrap.current, titleRef.current]) if (el) delete el.dataset.glitching
    }, duration.glitch * 1000)
  }, [])
  const glitch = useCallback(() => {
    const targets = [stageWrap.current, titleRef.current].filter((el): el is HTMLDivElement => el !== null)
    if (targets.length === 0) return
    gsap.killTweensOf(targets)
    window.clearTimeout(glitchTimer.current)
    if (reduced) {
      gsap.fromTo(targets, { opacity: 0.35 }, { opacity: 1, duration: duration.glitch, ease: 'none', clearProps: 'opacity' })
      return
    }
    // imperative on purpose: no React render, so the first glitched frame paints at once (see choose())
    for (const el of targets) el.dataset.glitching = ''
    holdGlitch()
    gsap.to(targets, {
      keyframes: { x: [0, -6, 6, -6, 4, -2, 0], skewX: [0, 4, -3, 2, -1, 0, 0] },
      duration: duration.glitch,
      ease: 'none',
      onComplete: () => void gsap.set(targets, { clearProps: 'transform' }),
    })
  }, [reduced, holdGlitch])

  const escape = useCallback(() => {
    const el = stageWrap.current
    if (!el || reduced) return
    gsap.killTweensOf(el)
    gsap
      .timeline({ onComplete: () => void gsap.set(el, { clearProps: 'transform' }) })
      .to(el, { xPercent: 118, rotate: 9, duration: 0.45, ease: gsapEase.in })
      .to(el, { xPercent: 0, rotate: 0, duration: 0.75, ease: gsapEase.overshoot, delay: 0.15 })
  }, [reduced])

  /* ── Possession Meter: 50 = it interrupts you, 80 = it tries to leave ── */
  const { speakLine } = talk
  useEffect(() => {
    const offI = possessionEvents.on('interrupt', ({ line }) => speakLine(line, { emotion: 'smug', interrupt: true }))
    const offE = possessionEvents.on('escape', ({ line }) => {
      escape()
      speakLine(line, { emotion: 'fear', interrupt: true })
    })
    return () => {
      offI()
      offE()
    }
  }, [speakLine, escape])

  /* Esc stops speech (not while a dialog or listbox owns Escape) */
  const { stop } = voice
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"],[role="listbox"]')) return
      stop()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [stop])

  /* ── spirit deck ── */
  const choose = useCallback(
    (id: PersonalityId, cursed: boolean) => {
      setShowCursed(cursed)
      window.clearTimeout(previewTimer.current)
      setPreview(null)
      const c = get()
      if (c.personalityCardId === id && c.cursedVariant === cursed) return
      // the beat paints first: the swap rebuilds the face and the voice (a long main-thread task today), so
      // start the glitch + sound now and apply the new spirit two frames later, behind the colour split
      glitch()
      play('possessionGlitch', { intensity: 0.5 })
      cancelAnimationFrame(swapFrame.current)
      swapFrame.current = requestAnimationFrame(() => {
        swapFrame.current = requestAnimationFrame(() => {
          patch((d) => applyPersonality(d, id, { cursed, productAccent }))
          holdGlitch() // the colour split lasts duration.glitch AFTER the new face lands
          react({ key: 'swap', emotion: 'surprise' }, 700)
          quietPoke.current = true
          setPokeKey((k) => k + 1)
          bumpPossession('personality')
          const p = getPersonality(id)
          setAnnounce(`${cursed ? p.cursed.name : p.name} has taken hold of ${c.name}.`)
          // the new voice is the reveal: one line in the new spirit (a user gesture, honours mute, captioned + logged)
          const next = get()
          const vars = { name: next.name, product: product.name }
          speakLine(cursed ? presetLine(id, next.voiceConfig.language, true) : pickSampleLine(p, next.voiceConfig.language, vars, Date.now()), { emotion: 'surprise' })
        })
      })
    },
    [get, patch, productAccent, react, glitch, holdGlitch, play, product.name, speakLine],
  )

  /* ── Cursed preview: a sealed card's look and voice on the stage for a few seconds. Never saved, never an unlock. ── */
  const endPreview = useCallback(() => {
    window.clearTimeout(previewTimer.current)
    setPreview(null)
    setAnnounce(`Preview over. ${get().name} is itself again.`)
  }, [get])
  const onPreview = useCallback(
    (id: PersonalityId) => {
      const look = applyPersonality(get(), id, { cursed: true, productAccent })
      const p = getPersonality(id)
      window.clearTimeout(previewTimer.current)
      setPreview({ id, creature: look })
      glitch()
      play('possessionGlitch', { intensity: 0.7 })
      setAnnounce(`Previewing ${p.cursed.name}. The card stays sealed.`)
      speakLine(p.cursed.catchphrase[look.voiceConfig.language], { emotion: 'smug', as: look })
      previewTimer.current = window.setTimeout(() => {
        glitch()
        endPreview()
      }, PREVIEW_MS)
    },
    [get, productAccent, glitch, play, speakLine, endPreview],
  )

  const onShowCursed = useCallback(
    (on: boolean) => {
      setShowCursed(on)
      if (!on && get().cursedVariant) choose(get().personalityCardId, false)
    },
    [get, choose],
  )

  const onLocked = useCallback(
    (reason: string) => {
      play('uiError')
      toast.warning('That card is still sealed.', { description: reason })
      setAnnounce(`Locked. ${reason}.`)
    },
    [play],
  )

  /* ── language (no mid-conversation switch: confirm, then a fresh conversation) ── */
  const applyLanguage = (l: Language, reset: boolean) => {
    voice.stop()
    patch((d) => changeLanguage(d, l))
    if (reset) talk.reset(`Language changed to ${LANGUAGE_LABEL[l]}. New conversation.`)
    setAnnounce(`Language changed to ${LANGUAGE_LABEL[l]}.`)
  }
  const requestLanguage = (l: Language) => {
    if (l === get().voiceConfig.language) return
    if (talk.hasHistory) setPendingLang(l)
    else applyLanguage(l, false)
  }

  const onEmote = (e: Emote) => react(e.emotion === 'sleeping' ? { key: e.id, sleeping: true } : { key: e.id, emotion: e.emotion }, EMOTE_MS)
  const sayCatchphrase = () => {
    const line = get().catchphrase?.trim()
    if (line) speakLine(line, { emotion: 'happy' })
  }
  const testLine = () => {
    const c = get()
    speakLine(pickSampleLine(getPersonality(c.personalityCardId), c.voiceConfig.language, { name: c.name, product: product.name }, Date.now()))
  }

  /* ── pieces (composed per breakpoint below; one stage only) ── */
  const shown = preview?.creature ?? draft
  const personaName = shown.cursedVariant ? getPersonality(shown.personalityCardId).cursed.name : getPersonality(shown.personalityCardId).name
  const liveId = liveCaptionTurnId(talk.turns, voice.line?.text, voice.state)
  const title = (
    <div ref={titleRef} className="relative z-10 -mb-[0.42em] flex flex-col pl-4 will-change-transform md:pl-6 data-[glitching]:[filter:drop-shadow(4px_0_0_var(--color-blood))_drop-shadow(-4px_0_0_var(--color-ecto))]">
      <h1 className="font-display text-display leading-[0.92] text-balance text-bone max-md:truncate max-md:text-title [text-shadow:4px_4px_0_var(--color-void)]">{draft.name}</h1>
    </div>
  )
  const stageLine = (
    <p className="pointer-events-none absolute top-[calc(0.5em+1.5rem)] left-4 z-[1] flex max-w-[46%] flex-wrap gap-x-2 font-mono text-label uppercase tracking-label text-ash md:left-6 md:max-w-[60%]">
      <GlitchText text={personaName} className={shown.cursedVariant ? 'text-blood' : 'text-violet'} />
      <span aria-hidden>·</span>
      <span className="truncate">{product.name}</span>
    </p>
  )
  // mobile: speech lives in a strip UNDER the stage (never over the product), visible from every tab
  const mobileSpeech = (
    <div className="flex min-h-12 items-start gap-2">
      <Captions voice={voice} compact className="min-w-0 flex-1 text-small" idle={`Tap ${draft.name} to poke it.`} />
      <VoiceControls voice={voice} compact className="shrink-0 flex-col items-end" />
    </div>
  )
  const stage = (
    <StageView
      creature={shown}
      product={product}
      handle={voice.handle}
      emotion={emotion}
      sleeping={sleeping}
      pokeKey={pokeKey}
      onPoke={onPoke}
      speaking={playing}
      wrapRef={stageWrap}
      label={desk3 || (tablet && !desk)}
      previewing={preview !== null}
      framing={tablet ? STAGE_FRAMING : MOBILE_FRAMING}
      quality={tablet ? 'high' : 'low'}
      stageClassName={cn(
        'w-full',
        // desktop: the stage takes every pixel the talk strip does not need (shell + title 123, talk strip about 250)
        desk
          ? 'h-[clamp(220px,calc(100dvh-436px),680px)]'
          : tablet
              ? 'h-[54dvh]'
              : // mobile: the stage never leaves the screen; it gives room to the panel while you tune
                tab === 'talk'
                ? 'h-[38dvh]'
                : 'h-[30dvh]',
      )}
      overlay={
        <>
          {stageLine}
          {emotesOnStage && (
            <EmoteRow
              stack
              iconOnly={!tall}
              active={override && override.key !== 'swap' ? override.key : null}
              onEmote={onEmote}
              className={cn('absolute left-3 z-[2]', tall ? 'top-16' : 'top-14')}
            />
          )}
          {tablet && (
            <VoiceControls
              voice={voice}
              className={cn('absolute bottom-3 z-[2] max-w-[34%] flex-col', emotesOnStage ? 'right-3 items-end' : 'left-3 items-start')}
            />
          )}
        </>
      }
    />
  )
  const emotes = (
    <EmoteRow
      active={override && override.key !== 'swap' ? override.key : null}
      onEmote={onEmote}
      grid={tablet && !desk}
      className={cn(
        desk && 'flex-wrap',
        // mobile: one row that scrolls; the fade on the right edge says there is more
        !tablet && '-mx-(--gutter) overflow-x-auto px-(--gutter) pb-1 [mask-image:linear-gradient(to_right,black_82%,transparent)] [scrollbar-width:none]',
      )}
    />
  )
  const log = (className?: string) => (
    <TranscriptLog turns={talk.turns} thinking={talk.thinking} creatureName={draft.name} liveId={liveId} className={className} />
  )
  const asked = talk.turns.some((t) => t.role === 'user')
  const starters = (className?: string, row = false) =>
    asked ? null : (
      <ConversationStarters language={draft.voiceConfig.language} creatureName={draft.name} onAsk={(q) => void talk.send(q)} disabled={talk.thinking} row={row} lead={!typing} className={className} />
    )
  const composer = (compact: boolean, privacyNote: boolean, className?: string) => (
    <Composer
      language={draft.voiceConfig.language}
      thinking={talk.thinking}
      error={talk.error}
      onSend={talk.send}
      inputRef={inputRef}
      compact={compact}
      privacyNote={privacyNote}
      onTyping={setTyping}
      className={className}
    />
  )
  const deck = (layout: 'rail' | 'carousel', className?: string, quietTitle = false) => (
    <SpiritDeck
      quietTitle={quietTitle}
      draft={draft}
      recommended={recommended}
      showCursed={showCursed}
      onShowCursed={onShowCursed}
      created={created}
      onChoose={choose}
      onLocked={onLocked}
      onPreview={onPreview}
      previewing={preview?.id ?? null}
      layout={layout}
      className={className}
    />
  )
  const temperament = (
    <TemperamentPanel
      draft={draft}
      onSlide={(k, v) => patch((d) => retune(d, { ...d.sliders, [k]: v }))}
      onCommit={() => void flush()}
      onCatchphrase={(t) => patch((d) => ({ ...d, catchphrase: t }))}
      onSay={sayCatchphrase}
      onRestore={() => {
        patch((d) => restorePreset(d, productAccent))
        setAnnounce('Preset restored.')
      }}
      speakingBusy={busy}
    />
  )
  const voicePanel = (
    <VoicePanel
      draft={draft}
      onLanguage={requestLanguage}
      onTrim={(k, v) => patch((d) => setVoiceTrim(d, k, v))}
      onCommit={() => void flush()}
      support={support}
      onUseHinglish={() => requestLanguage('hinglish')}
      onTestLine={testLine}
      note={voice.handle?.note ?? voice.error}
      speakingBusy={busy}
    />
  )
  const face = (
    <FacePanel
      draft={draft}
      onEye={(eyeStyle) => patch((d) => ({ ...d, appearance: { ...d.appearance, eyeStyle } }))}
      onMouth={(mouthStyle) => patch((d) => ({ ...d, appearance: { ...d.appearance, mouthStyle } }))}
      onAccessory={(a) => patch((d) => toggleAccessory(d, a))}
    />
  )
  const previewNote = preview && (
    <p role="note" className="rounded-control border border-blood/40 bg-blood/8 px-3 py-2 text-small text-bone">
      Previewing {getPersonality(preview.id).cursed.name}. These settings belong to {draft.name}'s own spirit and wait until the preview ends.
    </p>
  )
  // during a Cursed preview the instruments still show the saved spirit: dim and freeze them so they never look like the preview's values
  const frozen = (node: ReactNode) => (
    <div inert={preview !== null} className={cn('transition-opacity', preview && 'opacity-40')}>
      {node}
    </div>
  )
  const instruments = (
    <div className="flex flex-col gap-3">
    {previewNote}
    {frozen(
    <Accordion type="multiple" defaultValue={['temperament', 'voice']} className="flex flex-col">
      <AccordionItem value="temperament">
        <AccordionTrigger>Temperament</AccordionTrigger>
        <AccordionContent>{temperament}</AccordionContent>
      </AccordionItem>
      <AccordionItem value="voice">
        <AccordionTrigger>Voice</AccordionTrigger>
        <AccordionContent>{voicePanel}</AccordionContent>
      </AccordionItem>
      <AccordionItem value="face">
        <AccordionTrigger>Face</AccordionTrigger>
        <AccordionContent>{face}</AccordionContent>
      </AccordionItem>
    </Accordion>,
    )}
    </div>
  )
  const onward = (
    <div className={cn('flex flex-wrap items-center gap-3', tablet && 'justify-between')}>
      <OnwardBar creatureId={draft.id} className="flex-wrap" />
      <SaveChip state={save} onRetry={retry} />
    </div>
  )
  const liveTurn = liveId === null ? undefined : talk.turns.find((t) => t.id === liveId)
  // under the stage: what it is saying (big caption, full width), where the reply came from and the one-line voice truth
  const speechRow = (
    <div className="flex flex-col gap-1.5">
      <Captions voice={voice} className={cn(desk && 'relative h-[2lh] min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]')} />
      <div className="flex min-w-0 items-center gap-3">
        <ReplyMode turn={liveTurn} />
        <VoiceTruth voice={voice} className="min-w-0 flex-1" />
      </div>
    </div>
  )
  const columnH = 'h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-2rem)]'
  const sticky = cn('sticky top-[calc(var(--shell-inset-top)+1rem)]', columnH)
  // B1: on desktop the centre column IS the viewport; only the log, the deck and the instruments scroll
  const centre = (
    <div className={cn(sticky, 'flex min-h-0 min-w-0 flex-col gap-3')}>
      <div className="shrink-0">
        {title}
        {stage}
      </div>
      {!emotesOnStage && <div className="shrink-0">{emotes}</div>}
      <div className="shrink-0">{speechRow}</div>
      <section aria-label="Talk" className="flex min-h-0 flex-1 flex-col gap-2">
        {/* a swap or preview line can fill the log before the visitor asks anything: then the log shrinks, never the composer */}
        {log(asked ? 'min-h-[88px] flex-1' : talk.turns.length > 0 ? 'min-h-0 flex-1' : 'shrink-0')}
        {talk.turns.length === 0 && <div className="min-h-0 flex-1" />}
        {starters('shrink-0', true)}
        {composer(true, true, 'shrink-0')}
      </section>
    </div>
  )
  const trigger = 'flex-1 group-data-[variant=tray]/tabs-list:h-11'

  let body
  if (desk3) {
    body = (
      <div className="grid grid-cols-[minmax(236px,264px)_minmax(0,1fr)_minmax(280px,312px)] items-start gap-6 px-(--gutter) pt-4 pb-4">
        <aside className={cn(sticky, 'flex flex-col')} aria-label="Spirit deck">
          {deck('rail', 'h-full')}
        </aside>
        {centre}
        <aside className={cn(sticky, 'flex flex-col gap-4')} aria-label="Creature settings">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]">{instruments}</div>
          <div className="shrink-0 border-t border-slab pt-4">{onward}</div>
        </aside>
      </div>
    )
  } else if (desk) {
    // 1024-1399: two columns so the stage keeps its width; the deck and the instruments share one side panel
    body = (
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(290px,330px)] items-start gap-6 px-(--gutter) pt-4 pb-4">
        {centre}
        <aside className={cn(sticky, 'flex flex-col gap-4')} aria-label="Spirit and settings">
          <Tabs value={sideTab} onValueChange={setSideTab} className="min-h-0 flex-1 gap-4">
            <TabsList className="h-auto w-full shrink-0">
              <TabsTrigger value="spirit" className={trigger}>
                Spirit
              </TabsTrigger>
              <TabsTrigger value="tune" className={trigger}>
                Tune
              </TabsTrigger>
            </TabsList>
            <TabsContent value="spirit" className="flex min-h-0 flex-1 flex-col">
              {deck('rail', 'min-h-0 flex-1')}
            </TabsContent>
            <TabsContent value="tune" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]">
              {instruments}
            </TabsContent>
          </Tabs>
          <div className="shrink-0 border-t border-slab pt-4">{onward}</div>
        </aside>
      </div>
    )
  } else if (tablet) {
    body = (
      <div className="flex flex-col gap-5 px-(--gutter) pt-4 pb-12">
        <div>
          {title}
          {stage}
        </div>
        {emotes}
        {speechRow}
        <section aria-label="Talk" className="flex flex-col gap-3">
          <SpiritLine />
          {log('max-h-44')}
          {starters()}
          {composer(false, true)}
        </section>
        {deck('carousel')}
        <aside aria-label="Creature settings">{instruments}</aside>
        {onward}
      </div>
    )
  } else {
    // R2: the mobile column IS the viewport (minus the shell and the dock gap). The stage and the caption strip never
    // scroll away; only the active tab panel scrolls, and the composer sits at the bottom on the Talk tab.
    const panel = '-mx-(--gutter) min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--gutter) pb-4 [scrollbar-width:thin] [&>*]:shrink-0'
    body = (
      <div className="flex h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-1.5rem)] flex-col gap-2 px-(--gutter) pt-2">
        <div className="shrink-0">
          {title}
          {stage}
        </div>
        <div className="shrink-0">{mobileSpeech}</div>
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-3">
          <TabsList className="h-auto w-full shrink-0">
            <TabsTrigger value="spirit" className={trigger}>
              Spirit
            </TabsTrigger>
            <TabsTrigger value="voice" className={trigger}>
              Voice
            </TabsTrigger>
            <TabsTrigger value="talk" className={trigger}>
              Talk
            </TabsTrigger>
          </TabsList>
          <TabsContent value="spirit" className={cn(panel, 'flex flex-col gap-4')}>
            {/* one section open at a time, so the window under the stage never holds a 1800 px scroll */}
            <Accordion type="single" collapsible value={spiritSection} onValueChange={setSpiritSection} className="flex flex-col">
              <AccordionItem value="deck">
                <AccordionTrigger>Personality</AccordionTrigger>
                <AccordionContent>{deck('carousel', undefined, true)}</AccordionContent>
              </AccordionItem>
              <AccordionItem value="expressions">
                <AccordionTrigger>Expressions</AccordionTrigger>
                <AccordionContent>
                  <EmoteRow active={override && override.key !== 'swap' ? override.key : null} onEmote={onEmote} grid className="grid-cols-2" />
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="temperament">
                <AccordionTrigger>Temperament</AccordionTrigger>
                <AccordionContent>
                  {previewNote}
                  {frozen(temperament)}
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="face">
                <AccordionTrigger>Face</AccordionTrigger>
                <AccordionContent>{frozen(face)}</AccordionContent>
              </AccordionItem>
            </Accordion>
            {onward}
          </TabsContent>
          <TabsContent value="voice" className={cn(panel, 'flex flex-col gap-5')}>
            <VoiceTruth voice={voice} />
            {previewNote}
            {frozen(voicePanel)}
            <SpeechPrivacyNote />
            {onward}
          </TabsContent>
          <TabsContent value="talk" className="flex min-h-0 flex-1 flex-col gap-2">
            <section aria-label="Talk" className="flex min-h-0 flex-1 flex-col gap-2 pb-2">
              <SpiritLine compact />
              {log(talk.turns.length > 0 ? 'min-h-0 flex-1' : 'shrink-0')}
              {talk.turns.length === 0 && <div className="min-h-0 flex-1" />}
              {starters('shrink-0')}
              {/* the speech disclosure is read before the first message; it stays in the Voice tab afterwards */}
              {!asked && <SpeechPrivacyNote className="shrink-0 text-micro leading-snug" />}
            </section>
          </TabsContent>
        </Tabs>
        {tab === 'talk' && composer(true, false, 'shrink-0 -mx-(--gutter) border-t border-slab bg-void px-(--gutter) pt-2')}
      </div>
    )
  }

  return (
    <div
      className="relative [overflow-x:clip] md:min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] lg:overflow-clip"
      data-possess-studio={draft.id} data-layout={desk3 ? 'wide' : desk ? 'desk' : tablet ? 'tablet' : 'mobile'}>
      {/* keyboard path: the deck holds twelve cards, so the conversation is one Tab away from the top of the studio */}
      <a
        href="#possess-message"
        onClick={(e) => {
          e.preventDefault()
          if (!tablet) setTab('talk')
          requestAnimationFrame(() => requestAnimationFrame(() => inputRef.current?.focus()))
        }}
        className="sr-only rounded-control bg-bone px-3 py-2 text-small font-semibold text-void focus:not-sr-only focus:absolute focus:top-2 focus:left-(--gutter) focus:z-(--z-hud) focus:inline-flex focus:min-h-11 focus:items-center"
      >
        Skip to conversation
      </a>
      {body}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <Dialog open={pendingLang !== null} onOpenChange={(o) => !o && setPendingLang(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Switching language starts a new conversation</DialogTitle>
            <DialogDescription>
              {draft.name} forgets this conversation and answers in {pendingLang ? LANGUAGE_LABEL[pendingLang] : ''} from now on. Its personality and voice
              settings stay.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <StickerButton variant="ghost" onClick={() => setPendingLang(null)}>
              Keep talking
            </StickerButton>
            <StickerButton
              variant="secondary"
              onClick={() => {
                if (pendingLang) applyLanguage(pendingLang, true)
                setPendingLang(null)
              }}
            >
              Start over in {pendingLang ? LANGUAGE_LABEL[pendingLang] : ''}
            </StickerButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
