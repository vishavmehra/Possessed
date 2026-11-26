/**
 * Right-hand instruments: Temperament (sliders, catchphrase), Voice (language, speed, pitch, HD voice), Face
 * (eyes, mouth, accessories), plus the onward bar and the save chip. Every value is the live draft.
 */
import { useId } from 'react'
import { ArrowRight, Check, Download, PowerOff, RotateCcw, TriangleAlert, Volume2 } from 'lucide-react'
import { ACCESSORY_IDS, STAT_LABELS, getPersonality, type StatKey } from '@shared/personalities'
import { EYE_STYLES, LANGUAGES, MOUTH_STYLES, type Creature, type EyeStyle, type Language, type MouthStyle } from '@shared/schemas'
import { Chip } from '@/components/ui/Chip'
import { Field } from '@/components/ui/Field'
import { Textarea } from '@/components/ui/input'
import { Meter } from '@/components/ui/Meter'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KOKORO_PLANS, formatMB, hdVoiceDownloadCopy, useHdVoice, type LanguageSupport } from '@/engine/voice'
import { cn } from '@/lib/utils'
import { useLanguageSupport, type SaveState } from './hooks'
import { LANGUAGE_LABEL, MAX_ACCESSORIES, engineNoteCopy } from './logic'

const STATS = Object.keys(STAT_LABELS) as StatKey[]
const label = 'font-mono text-label uppercase tracking-label text-dust'

/* ───────────── Temperament ───────────── */

export function TemperamentPanel({
  draft,
  onSlide,
  onCommit,
  onCatchphrase,
  onSay,
  onRestore,
  speakingBusy,
}: {
  draft: Creature
  onSlide: (key: StatKey, v: number) => void
  onCommit: () => void
  onCatchphrase: (text: string) => void
  onSay: () => void
  onRestore: () => void
  speakingBusy: boolean
}) {
  const phrase = draft.catchphrase ?? ''
  return (
    <div className="flex flex-col gap-5">
      {STATS.map((k) => (
        <SliderRow
          key={k}
          name={STAT_LABELS[k]}
          value={draft.sliders[k]}
          min={0}
          max={100}
          step={1}
          format={(v) => String(Math.round(v))}
          valueText={(v) => `${STAT_LABELS[k]} ${Math.round(v)} of 100`}
          onChange={(v) => onSlide(k, v)}
          onCommit={onCommit}
        />
      ))}
      <Field label="Catchphrase" aside={`${phrase.length}/140`} hint="It says this when you ask it to.">
        <Textarea rows={2} value={phrase} maxLength={140} onChange={(e) => onCatchphrase(e.target.value.replace(/\n/g, ' ').slice(0, 140))} lang={draft.voiceConfig.language === 'hi' ? 'hi' : undefined} className="min-h-[calc(2lh+1.25rem)] resize-none" />
      </Field>
      <div className="flex flex-wrap gap-3">
        <StickerButton
          size="md"
          variant="secondary"
          icon={<Volume2 size={16} strokeWidth={1.75} />}
          onClick={onSay}
          disabled={!phrase.trim() || speakingBusy}
          disabledReason={!phrase.trim() ? 'Write a catchphrase first' : 'It is already speaking'}
        >
          Say it
        </StickerButton>
        <StickerButton size="md" variant="ghost" icon={<RotateCcw size={16} strokeWidth={1.75} />} onClick={onRestore}>
          Restore preset
        </StickerButton>
      </div>
    </div>
  )
}

function SliderRow({
  name,
  value,
  min,
  max,
  step,
  format,
  valueText,
  onChange,
  onCommit,
  hint,
}: {
  name: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  valueText: (v: number) => string
  onChange: (v: number) => void
  onCommit?: () => void
  hint?: string
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span id={id} className="font-sans text-small font-semibold text-bone">
          {name}
        </span>
        <span className="font-mono text-label text-bone tabular-nums">{format(value)}</span>
      </div>
      <Slider
        aria-labelledby={id}
        thumbLabel={name}
        value={[value]}
        min={min}
        max={max}
        step={step}
        getAriaValueText={valueText}
        tone="ecto"
        // instruments stay neutral so the one ecto action (Send) and the creature lead the screen (DD 6)
        className="[&_[data-slot=slider-range]]:bg-bone/70"
        onValueChange={([v]) => v !== undefined && onChange(v)}
        onValueCommit={onCommit}
      />
      {hint && <p className="text-small text-ash">{hint}</p>}
    </div>
  )
}

/* ───────────── Voice ───────────── */

export function VoicePanel({
  draft,
  onLanguage,
  onTrim,
  onCommit,
  support,
  onUseHinglish,
  onTestLine,
  note,
  speakingBusy,
}: {
  draft: Creature
  onLanguage: (l: Language) => void
  onTrim: (key: 'rate' | 'pitch', v: number) => void
  onCommit: () => void
  support: LanguageSupport | null
  onUseHinglish: () => void
  onTestLine: () => void
  note?: string | null
  speakingBusy: boolean
}) {
  const hd = useHdVoice()
  const lang = draft.voiceConfig.language
  const hdSpeaks = hd.optedIn && hd.status !== 'unsupported' && lang === 'en'
  const langId = useId()
  // asked before the user picks Hindi, so the toggle itself says when it would be captions only (VOICE.md)
  const hindi = useLanguageSupport('hi', getPersonality(draft.personalityCardId).voice.webSpeech.preferGender)
  const hindiSilent = hindi !== null && !hindi.audible
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span id={langId} className="font-sans text-small font-semibold text-bone">
          Language
        </span>
        <ToggleGroup
          type="single"
          aria-labelledby={langId}
          value={lang}
          onValueChange={(v) => v && onLanguage(v as Language)}
          className="w-full"
        >
          {LANGUAGES.map((l) => (
            <ToggleGroupItem
              key={l}
              value={l}
              aria-label={l === 'hi' && hindiSilent ? 'Hindi, captions only on this device' : LANGUAGE_LABEL[l]}
              className="h-11 flex-1"
            >
              {l === 'en' ? 'EN' : l === 'hi' ? <span lang="hi">हिंदी</span> : 'Hinglish'}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-small text-ash">
          Changing the language starts a new conversation.{hindiSilent && lang !== 'hi' ? ' Hindi would be captions only here: no Hindi voice is installed.' : ''}
        </p>
        {support && !support.audible && (
          <div className="flex flex-col gap-2 rounded-control border border-candy/40 bg-candy/8 p-3" role="note">
            <p className="flex gap-2 text-small text-candy">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />
              {lang === 'hi' ? 'No Hindi voice is installed on this device. Captions are on, audio is off.' : support.reason}
            </p>
            {lang === 'hi' && (
              <StickerButton size="md" variant="ghost" className="self-start" onClick={onUseHinglish}>
                Use Hinglish
              </StickerButton>
            )}
          </div>
        )}
        {support?.audible && support.reason && <p className="text-small text-candy">{support.reason}</p>}
        {support?.audible && support.voiceLabel && (
        <p className="truncate font-mono text-micro uppercase tracking-label text-dust" title={support.voiceLabel}>
          Found a voice for {LANGUAGE_LABEL[draft.voiceConfig.language]} on this device
          <span className="sr-only">: {support.voiceLabel}</span>
        </p>
      )}
      </div>

      <SliderRow
        name="Voice speed"
        value={draft.voiceConfig.rate}
        min={0.5}
        max={2}
        step={0.05}
        format={(v) => `${v.toFixed(2)}×`}
        valueText={(v) => `Speed ${v.toFixed(2)} times`}
        onChange={(v) => onTrim('rate', v)}
        onCommit={onCommit}
      />
      <SliderRow
        name="Voice pitch"
        value={draft.voiceConfig.pitch}
        min={0.5}
        max={2}
        step={0.05}
        format={(v) => `${v.toFixed(2)}×`}
        valueText={(v) => `Pitch ${v.toFixed(2)} times`}
        onChange={(v) => onTrim('pitch', v)}
        onCommit={onCommit}
        hint={hdSpeaks ? 'HD voice has no pitch control. Pitch applies to browser voices.' : undefined}
      />
      <StickerButton size="md" variant="secondary" icon={<Volume2 size={16} strokeWidth={1.75} />} className="self-start" onClick={onTestLine} disabled={speakingBusy} disabledReason="It is already speaking">
        Hear a test line
      </StickerButton>
      {note && <p className="text-small text-dust">{engineNoteCopy(note)}</p>}
      <HdVoice />
    </div>
  )
}

const HD_COPY = { off: 'Off', idle: 'On (loads on first use)', downloading: 'Downloading', loading: 'Loading', ready: 'Ready', error: 'Failed', unsupported: 'Unsupported' } as const

/** Explicit opt-in for the in-browser Kokoro voice (English only). Nothing downloads until the button is pressed. */
function HdVoice() {
  const hd = useHdVoice()
  const busy = hd.status === 'downloading' || hd.status === 'loading'
  return (
    <div className="flex flex-col gap-3 border-t border-slab pt-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-sans text-small font-semibold text-bone">HD voice</span>
        <Chip size="sm" tone={hd.status === 'ready' ? 'ecto' : hd.status === 'error' ? 'blood' : busy ? 'candy' : 'neutral'}>
          {HD_COPY[hd.status]}
        </Chip>
      </div>
      {hd.status === 'unsupported' ? (
        <p className="text-small text-ash">This browser cannot run HD voice. The browser voice is used instead.</p>
      ) : (
        <p className="text-small text-ash">{hdVoiceDownloadCopy(hd.mode)}</p>
      )}
      {(busy || hd.status === 'ready') && (
        <Meter kind="progress" label="Voice model" value={hd.progress} min={0} max={1} valueText={`${Math.round(hd.progress * 100)} percent`} tone="violet" />
      )}
      {hd.status === 'ready' && hd.device && <p className="font-mono text-micro uppercase text-ecto">Running on {hd.device}</p>}
      {hd.error && (
        <p role="alert" className="text-small text-blood">
          {hd.error}
        </p>
      )}
      {hd.status !== 'unsupported' && (
        <div className="flex flex-wrap gap-2">
          {!hd.optedIn || hd.status === 'error' ? (
            <StickerButton size="md" variant="special" icon={<Download size={16} strokeWidth={1.75} />} loading={busy} loadingLabel="Downloading…" onClick={() => void hd.enable()}>
              {hd.status === 'error' ? 'Retry download' : `Enable HD voice (${formatMB(KOKORO_PLANS[hd.mode].bytes)})`}
            </StickerButton>
          ) : (
            <StickerButton size="md" variant="ghost" icon={<PowerOff size={16} strokeWidth={1.75} />} disabled={busy} onClick={hd.disable}>
              Turn off HD voice
            </StickerButton>
          )}
        </div>
      )}
    </div>
  )
}

/* ───────────── Face ───────────── */

export function FacePanel({
  draft,
  onEye,
  onMouth,
  onAccessory,
}: {
  draft: Creature
  onEye: (e: EyeStyle) => void
  onMouth: (m: MouthStyle) => void
  onAccessory: (id: string) => void
}) {
  const worn = draft.appearance.accessories
  const preset = getPersonality(draft.personalityCardId)
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <StyleSelect label="Eye style" value={draft.appearance.eyeStyle} options={EYE_STYLES} preset={draft.cursedVariant ? preset.cursed.eyeStyle : preset.animation.eyeStyle} onChange={onEye} />
        <StyleSelect label="Mouth style" value={draft.appearance.mouthStyle} options={MOUTH_STYLES} preset={draft.cursedVariant ? preset.cursed.mouthStyle : preset.animation.mouthStyle} onChange={onMouth} />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span className="font-sans text-small font-semibold text-bone">Accessories</span>
          <span className={cn(label, 'tabular-nums')}>
            {worn.length}/{MAX_ACCESSORIES}
          </span>
        </div>
        <div role="group" aria-label="Accessories" className="flex flex-wrap gap-2">
          {ACCESSORY_IDS.map((a) => (
            <Chip key={a} pressed={worn.includes(a)} onClick={() => onAccessory(a)} className="min-h-11 capitalize">
              {a}
            </Chip>
          ))}
        </div>
        <Chip tone="candy" size="sm" className="self-start">
          Saved, but not drawn on the stage yet
        </Chip>
      </div>
    </div>
  )
}

function StyleSelect<T extends string>({ label: name, value, options, preset, onChange }: { label: string; value: T; options: readonly T[]; preset: T; onChange: (v: T) => void }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span id={id} className="font-sans text-small font-semibold text-bone">
        {name}
      </span>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger aria-labelledby={id} className="w-full capitalize">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o} className="capitalize">
              {o.replace('-', ' ')}
              {o === preset ? ' (card)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/* ───────────── onward + save ───────────── */

/** The ONLY place onward URLs are built. Query params are provisional until Stitch / Unleash confirm them (R4). */
export function OnwardBar({ creatureId, className }: { creatureId: string; className?: string }) {
  const id = encodeURIComponent(creatureId)
  const links = [
    { to: `/stitch?a=${id}`, label: 'Stitch it' },
    { to: `/unleash?creature=${id}`, label: 'Make a reel' },
    { to: `/haunt/${id}`, label: 'Haunt it' },
    { to: '/codex', label: 'Codex' },
  ]
  return (
    <nav aria-label="Take this creature onward" className={cn('flex gap-3', className)}>
      {links.map((l) => (
        <StickerLink key={l.to} to={l.to} size="md" variant="secondary" trailingIcon={<ArrowRight size={16} strokeWidth={1.75} />} className="shrink-0">
          {l.label}
        </StickerLink>
      ))}
    </nav>
  )
}

export function SaveChip({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === 'error')
    return (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-pill border border-candy/60 bg-candy/12 px-3 text-small text-candy hover:bg-candy/20"
      >
        <TriangleAlert className="size-4" strokeWidth={2} aria-hidden />
        Save failed. Retry
      </button>
    )
  return (
    <Chip tone={state === 'saved' ? 'neutral' : 'violet'} icon={state === 'saved' ? <Check strokeWidth={2.5} /> : undefined} role="status" data-save-state={state}>
      {state === 'saved' ? 'Saved on this device' : 'Saving…'}
    </Chip>
  )
}
