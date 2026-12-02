/**
 * The focal object: a live CreatureStage on an inset well, the taped specimen label, the control deck
 * (six expressions + voice state + stop/pause/replay), captions and the honest mouth readout.
 */
import { Suspense, lazy, useMemo, useRef, type ReactNode, type Ref } from 'react'
import { Angry, Laugh, Moon, Pause, Play, RotateCcw, ScanEye, Smile, Sparkles, Square } from 'lucide-react'
import { getCardView, getPersonality } from '@shared/personalities'
import type { Creature, Emotion, Product } from '@shared/schemas'
import { CreatureStage } from '@/components/creatures/CreatureStage'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { WithTooltip } from '@/components/ui/tooltip'
import { planText, type VoiceHandle, type VoiceState } from '@/engine/voice'
import { cn } from '@/lib/utils'
import { useSession } from '@/state/session'
import { useSpeechFrame, type SpokenLine, type VoiceChannel } from './hooks'
import { ENGINE_LABEL, EMOTES, LANGUAGE_LABEL, VOICE_STATE_COPY, syncCopy, type Emote } from './logic'

const WEBGL = typeof window !== 'undefined' && hasWebGL()
// the Blender lab behind the creature: its own chunk (three + GLBs), never fetched without WebGL or on the lowest tier
const LabBackdrop = lazy(() => import('@/components/fx3d/LabBackdrop'))
const DEMO_TITLE = 'Demo creature from the Demo Crypt'

/** Text equivalent of the 3D stage (DD 12): who it is, its spirit, the product and what it is doing right now. */
const stageLabel = (who: string, spirit: string, productName: string, speaking: boolean, sleeping: boolean, emotion: Emotion | undefined, previewing: boolean) =>
  `${who}, ${spirit}, a possessed ${productName}, ${speaking ? 'speaking' : sleeping ? 'asleep' : `feeling ${emotion ?? 'calm'}`}${previewing ? '. Cursed preview, not unlocked' : ''}`

export function StageView({
  creature,
  product,
  handle,
  emotion,
  sleeping,
  pokeKey,
  onPoke,
  speaking,
  wrapRef,
  className,
  stageClassName,
  overlay,
  label = true,
  framing,
  quality = 'high',
  previewing = false,
}: {
  creature: Creature
  product: Product
  handle: VoiceHandle | null
  emotion?: Emotion
  sleeping: boolean
  pokeKey: number
  onPoke: () => void
  speaking: boolean
  wrapRef: Ref<HTMLDivElement>
  className?: string
  stageClassName?: string
  overlay?: ReactNode
  label?: boolean
  framing?: { align?: number; zoom?: number }
  quality?: 'high' | 'low'
  /** the stage is showing a timed Cursed preview, not the saved creature */
  previewing?: boolean
}) {
  const p = getPersonality(creature.personalityCardId)
  const view = getCardView(creature.personalityCardId, creature.voiceConfig.language, creature.cursedVariant)
  const name = creature.cursedVariant ? p.cursed.name : p.name
  return (
    <figure className={cn('relative m-0', className)}>
      <Panel variant="inset" padding="none" className="relative isolate overflow-visible">
        {/* The lab is the FIRST child so the transparent creature canvas paints over it. */}
        {WEBGL && (
          <Suspense fallback={null}>
            <LabBackdrop className="rounded-panel" />
          </Suspense>
        )}
        {/* GSAP owns this wrapper's transform (glitch jitter, meter escape); the glitch colour split is CSS. */}
        <div
          ref={wrapRef}
          data-possess-stage=""
          className="relative will-change-transform data-[glitching]:[filter:drop-shadow(5px_0_0_var(--color-blood))_drop-shadow(-5px_0_0_var(--color-ecto))]"
        >
          <CreatureStage
            creature={creature}
            product={product}
            speech={handle}
            emotion={emotion}
            sleeping={sleeping}
            pokeKey={pokeKey}
            onPoke={onPoke}
            framing={framing}
            quality={quality}
            className={stageClassName}
          />
        </div>
        {!WEBGL && (
          <p className="absolute bottom-3 left-3 rounded-control bg-void/80 px-3 py-1.5 text-small text-candy">3D unavailable on this device. Showing the flat specimen.</p>
        )}
        {overlay}
      </Panel>
      {label && (
        <Panel
          variant="specimen"
          padding="sm"
          tape="tr"
          className="absolute top-5 right-4 w-56 rotate-[1.5deg] max-md:hidden xl:-right-3"
          aria-label="Specimen label"
        >
          <p className="font-mono text-micro font-bold uppercase tracking-label text-void/70">Specimen · {creature.isDemo ? 'Demo crypt' : 'Your crypt'}</p>
          <p className="mt-1 font-sans text-small leading-snug font-semibold text-void">{view.tagline}</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-micro uppercase text-void/80">
            <dt>Spirit</dt>
            <dd className="truncate">{name}</dd>
            <dt>Voice</dt>
            <dd>{view.voiceSummary}</dd>
            <dt>Tongue</dt>
            <dd>{LANGUAGE_LABEL[creature.voiceConfig.language]}</dd>
          </dl>
          {(creature.isDemo || creature.cursedVariant) && (
            <span className="mt-2 flex flex-wrap items-center gap-2">
              {creature.isDemo && <DemoTag title={DEMO_TITLE} />}
              {creature.cursedVariant && (
                <Stamp tone="blood" animate>
                  {previewing ? 'Preview' : 'Cursed'}
                </Stamp>
              )}
            </span>
          )}
        </Panel>
      )}
      {!label && (creature.isDemo || previewing) && (
        // mobile: the specimen label is too big for the stage, so a taped strip keeps the demo cue (DD 7)
        <p className="paper absolute top-3 right-3 z-[3] flex max-w-[52%] rotate-[1.5deg] items-center gap-2 rounded-stamp px-2 py-1 font-mono text-micro uppercase tracking-label text-void shadow-hard-sm">
          <span className="truncate">{previewing ? 'Cursed preview' : 'Specimen'}</span>
          {creature.isDemo && <DemoTag title={DEMO_TITLE} />}
        </p>
      )}
      <span role="img" className="sr-only" aria-label={stageLabel(creature.name, name, product.name, speaking, sleeping, emotion, previewing)} />
      <figcaption className="sr-only">
        {creature.name}, a possessed {product.name}. Personality {name}.{creature.cursedVariant ? ' Cursed.' : ''} {speaking ? 'Speaking.' : sleeping ? 'Asleep.' : 'Awake.'}
      </figcaption>
    </figure>
  )
}

const EMOTE_ICON: Record<string, ReactNode> = {
  happy: <Smile strokeWidth={1.75} />,
  angry: <Angry strokeWidth={1.75} />,
  surprised: <Sparkles strokeWidth={1.75} />,
  sleepy: <Moon strokeWidth={1.75} />,
  suspicious: <ScanEye strokeWidth={1.75} />,
  excited: <Laugh strokeWidth={1.75} />,
}

export function EmoteRow({
  active,
  onEmote,
  grid,
  stack,
  iconOnly,
  className,
}: {
  active: string | null
  onEmote: (e: Emote) => void
  grid?: boolean
  stack?: boolean
  /** short stages: a 2-column pad of icon chips, the name in a tooltip and for screen readers */
  iconOnly?: boolean
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label="Expressions"
      className={cn(grid ? 'grid grid-cols-3 gap-1.5' : stack ? (iconOnly ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col items-start gap-1.5') : 'flex gap-1.5', className)}
    >
      {EMOTES.map((e) => {
        const chip = (
        <Chip
          key={e.id}
          size="md"
          pressed={active === e.id}
          icon={EMOTE_ICON[e.id]}
          onClick={() => onEmote(e)}
          className={cn('min-h-11 shrink-0 px-2.5', grid && 'justify-center', stack && active !== e.id && 'bg-void/80', iconOnly && 'min-w-11 justify-center px-0')}
        >
          {iconOnly ? <span className="sr-only">{e.label}</span> : e.label}
        </Chip>
        )
        return iconOnly ? (
          <WithTooltip key={e.id} label={e.label}>
            <span className="inline-flex">{chip}</span>
          </WithTooltip>
        ) : (
          chip
        )
      })}
    </div>
  )
}

const SPEAKING: VoiceState[] = ['generating', 'playing', 'paused']

/** Voice state you can trust: the chip is the engine's state, the buttons act on the one live handle. */
export function VoiceControls({ voice, compact = false, className }: { voice: VoiceChannel; compact?: boolean; className?: string }) {
  const muted = useSession((s) => s.muted)
  const { state, handle } = voice
  const live = SPEAKING.includes(state)
  const tone = state === 'playing' ? 'ecto' : state === 'error' ? 'candy' : state === 'generating' || state === 'paused' ? 'violet' : 'neutral'
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      {/* compact (mobile strip): while it speaks, the Stop button stands in for the chip so the strip stays one row high */}
      <Chip tone={tone} role="status" data-voice-state={state} aria-live="polite" className={cn('min-h-9', compact && live && 'sr-only')}>
        {VOICE_STATE_COPY[state]}
        {muted && state !== 'idle' ? '. Muted' : ''}
      </Chip>
      {!compact && (state === 'playing' || state === 'paused') && (
        <StickerButton
          size="sm"
          variant="ghost"
          icon={state === 'paused' ? <Play size={16} strokeWidth={1.75} /> : <Pause size={16} strokeWidth={1.75} />}
          onClick={state === 'paused' ? voice.resume : voice.pause}
        >
          {state === 'paused' ? 'Resume' : 'Pause'}
        </StickerButton>
      )}
      {/* only while something is speaking (Esc always works); a dead button would sit on the stage */}
      {live && (
      <StickerButton
        size={compact ? 'md' : 'sm'}
        variant="danger"
        icon={<Square size={14} strokeWidth={2} />}
        disabled={!live}
        disabledReason="Nothing is speaking"
        onClick={voice.stop}
        aria-keyshortcuts="Escape"
        aria-label={compact ? 'Stop speaking' : undefined}
      >
        {compact ? 'Stop' : 'Stop speaking'}
      </StickerButton>
      )}
      {!compact && handle && (state === 'ended' || state === 'stopped') && voice.line && (
        <StickerButton size="sm" variant="ghost" icon={<RotateCcw size={16} strokeWidth={1.75} />} onClick={() => void voice.say(voice.line!.text, voice.line!.emotion)}>
          Replay
        </StickerButton>
      )}
    </div>
  )
}

/** Engine, voice and sync honesty line + the live mouth shape (written per frame through a ref, no re-render). */
export function VoiceTruth({ voice, className }: { voice: VoiceChannel; className?: string }) {
  const muted = useSession((s) => s.muted)
  const mouth = useRef<HTMLSpanElement>(null)
  const sync = useRef<HTMLSpanElement>(null)
  const { handle, state } = voice
  useSpeechFrame(handle, state === 'playing', (s) => {
    // Web Speech upgrades syncQuality on its first word-boundary event, mid-line: keep the label truthful live
    const q = sync.current
    if (handle && q && q.dataset.sync !== handle.syncQuality) {
      q.dataset.sync = handle.syncQuality
      q.textContent = syncCopy(handle.syncQuality)
      q.className = handle.syncQuality === 'estimated' ? 'truncate text-ash' : 'truncate text-ecto'
    }
    const el = mouth.current
    if (!el || el.dataset.viseme === s.viseme) return
    el.dataset.viseme = s.viseme
    el.textContent = s.viseme === 'rest' ? 'rest' : s.viseme
  })
  return (
    <p className={cn('flex min-w-0 items-center gap-x-2 overflow-hidden font-mono text-micro whitespace-nowrap uppercase tracking-label text-dust', className)}>
      {muted && <span className="shrink-0 text-candy">Muted. Captions only.</span>}
      {muted && <span aria-hidden>·</span>}
      {handle ? (
        <WithTooltip label={`Voice: ${handle.voiceLabel}`}>
          <span tabIndex={0} data-engine={handle.engineId} className="shrink-0 cursor-help underline decoration-dotted underline-offset-2">
            {ENGINE_LABEL[handle.engineId]}
            <span className="sr-only">, {handle.voiceLabel}</span>
          </span>
        </WithTooltip>
      ) : (
        !muted && <span className="shrink-0">No voice yet</span>
      )}
      {handle && <span aria-hidden>·</span>}
      {handle && (
        <span key={handle.voiceLabel + handle.engineId} ref={sync} data-sync={handle.syncQuality} className={cn('truncate', handle.syncQuality === 'estimated' ? 'text-ash' : 'text-ecto')}>
          {syncCopy(handle.syncQuality)}
        </span>
      )}
      <span aria-hidden>·</span>
      <span className="shrink-0">
        Mouth{' '}
        <span ref={mouth} data-viseme="rest" data-mouth-readout="" className="text-bone">
          rest
        </span>
      </span>
    </p>
  )
}

/** The creature's current line, the spoken word lit from the speech timeline. */
export function Captions({ voice, className, compact, idle = 'Say something to hear it.' }: { voice: VoiceChannel; className?: string; compact?: boolean; idle?: string }) {
  const { handle, state, line } = voice
  return (
    <div className={cn('leading-snug text-bone', compact ? '' : 'min-h-[2lh] text-lead', className)} aria-live="off">
      {line ? <CaptionLine key={line.text + state} line={line} handle={handle} playing={state === 'playing'} compact={compact} /> : <p className="text-ash">{idle}</p>}
      {state === 'generating' && <p className="mt-1 font-mono text-micro uppercase tracking-label text-violet">Finding its voice…</p>}
      {state === 'error' && <p className="mt-1 text-small text-candy">This spirit has lost its voice. Try text mode.</p>}
    </div>
  )
}

function CaptionLine({ line, handle, playing, compact }: { line: SpokenLine; handle: VoiceHandle | null; playing: boolean; compact?: boolean }) {
  const words = useMemo(() => planText(line.text, line.language).words, [line])
  const box = useRef<HTMLParagraphElement>(null)
  const cur = useRef(-1)
  useSpeechFrame(handle, playing, (s) => {
    if (s.wordIndex === cur.current) return
    box.current?.querySelector(`[data-w="${cur.current}"]`)?.removeAttribute('data-current')
    cur.current = s.wordIndex
    const el = s.wordIndex >= 0 ? box.current?.querySelector<HTMLElement>(`[data-w="${s.wordIndex}"]`) : null
    el?.setAttribute('data-current', '')
    // compact (mobile overlay): keep the spoken word inside the 3-line window
    if (compact && el && box.current) box.current.scrollTop = Math.max(0, el.offsetTop - el.offsetHeight)
    // desktop caption box is height-capped: follow the spoken word inside it (never scrolls the page)
    const wrap = box.current?.parentElement
    if (!compact && el && wrap && wrap.scrollHeight > wrap.clientHeight) wrap.scrollTop = Math.max(0, el.offsetTop - wrap.clientHeight / 2)
  })
  const t = line.text
  return (
    <p ref={box} lang={line.language === 'hi' ? 'hi' : 'en'} className={compact ? 'relative max-h-[3lh] overflow-hidden' : 'text-balance'}>
      {!compact && (
        <span aria-hidden className="mr-2 font-display text-title leading-[0] text-violet">
          “
        </span>
      )}
      {words.length === 0
        ? t
        : words.map((w, i) => (
            <span key={w.index}>
              {t.slice(i === 0 ? 0 : words[i - 1]!.end, w.start)}
              <span data-w={w.index} className="rounded-[3px] transition-colors duration-75 data-[current]:bg-ecto data-[current]:text-void">
                {t.slice(w.start, w.end)}
              </span>
              {i === words.length - 1 ? t.slice(w.end) : null}
            </span>
          ))}
    </p>
  )
}
