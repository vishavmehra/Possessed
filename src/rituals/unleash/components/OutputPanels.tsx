/**
 * Sound tab, Export tab, and the action bar under the stage (one primary that changes with the phase).
 */
import { useEffect, useState, type RefObject } from 'react'
import { Link } from 'react-router'
import { AudioLines, Download, Eye, Film, PenLine, Play, RotateCcw, Send, Share2, Square } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import type { ExportStage } from '@/engine/reel'
import { MUSIC_MOOD_INFO, MUSIC_MOODS } from '@/engine/audio'
import { hdVoiceDownloadCopy, useHdVoice } from '@/engine/voice'
import { useSession } from '@/state/session'
import {
  Chip,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Meter,
  Panel,
  RitualLoader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  StickerButton,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from '@/components/ui'
import { cn } from '@/lib/utils'
import { db, type ReelRecord } from '@/services/db'
import { useImageUrl } from '@/services/images'
import { useCrypt } from '@/state/crypt'
import { duration, ease } from '@/styles/motion'
import { cardFor } from '../formats'
import { fmtBytes, fmtSec, HOOK_LABEL } from '../reelOps'
import { shareInputFor, useReelPost, type ReelPost } from '../reelPost'
import { REVIEW_LABEL } from '../review'
import { QUALITY, type Mood, type Quality, type Unleash } from '../useUnleash'
import { holdReason, REVIEW_TONE, ReviewPanel, SharePanel } from './PostPanels'

const NO_VOICE = 'Write the reel first. The file will hold captions, music, effects and, with the HD voice on, the creature’s recorded lines.'

/* ───────────────────────── Sound ───────────────────────── */

const MOOD_LABEL: Record<Mood, string> = {
  score: 'Format score',
  'spooky-fun': 'Spooky fun',
  hype: 'Hype',
  dramatic: 'Dramatic',
  cozy: 'Cozy',
  cursed: 'Cursed',
  off: 'Off',
}

function Volume({ label, value, onChange, disabled, reason }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; reason?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-small font-medium text-bone">{label}</span>
        <span className="font-mono text-micro tabular-nums text-dust">{disabled ? 'n/a' : `${value}%`}</span>
      </div>
      <Slider
        value={[value]}
        min={0}
        max={100}
        step={5}
        aria-label={label}
        getAriaValueText={(v) => `${label} ${v} percent`}
        onValueChange={([v]) => onChange(v ?? 0)}
        disabled={disabled}
      />
      {reason && <p className="text-small text-ash">{reason}</p>}
    </div>
  )
}

export function SoundPanel({ u }: { u: Unleash }) {
  const set = (k: 'voice' | 'music' | 'sfx') => (v: number) => u.setSound({ ...u.sound, [k]: v })
  const voiceInFile = !!u.plan && u.plan.audio.dialogueMode !== 'none'
  const moodInfo = u.sound.mood !== 'off' && u.sound.mood !== 'score' ? MUSIC_MOOD_INFO[u.sound.mood] : null
  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-sans text-heading font-semibold text-bone">Sound</h2>
      <Panel variant="specimen" padding="sm">
        <p className="font-mono text-micro font-bold uppercase tracking-label text-void/70">What the file contains</p>
        <p className="mt-1 text-small text-void">{u.plan ? u.plan.audio.note : NO_VOICE}</p>
        <p className="mt-1 text-small text-void/75">Mute changes the preview only. The file keeps its sound.</p>
      </Panel>
      <Volume
        label="Voice"
        value={u.sound.voice}
        onChange={set('voice')}
        disabled={!voiceInFile}
        reason={voiceInFile ? undefined : 'No recorded voice in this reel yet. The voice status next to Export says why. Hear it on a scene plays a line in the browser.'}
      />
      <Volume label="Music" value={u.sound.music} onChange={set('music')} disabled={u.sound.mood === 'off'} />
      <Volume label="Effects" value={u.sound.sfx} onChange={set('sfx')} />
      <Field label="Music mood" hint={u.sound.mood === 'score' ? 'The reel engine’s own score for this format.' : moodInfo ? `${moodInfo.description} Original, generated on this device.` : 'No music bed. Effects still play.'}>
        <Select value={u.sound.mood} onValueChange={(v) => u.setSound({ ...u.sound, mood: v as Mood })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(['score', ...MUSIC_MOODS, 'off'] as Mood[]).map((m) => (
              <SelectItem key={m} value={m}>
                {MOOD_LABEL[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div role="status" className="flex flex-col gap-2">
        {u.mix.status === 'idle' && <p className="font-mono text-label uppercase tracking-label text-dust">No soundtrack yet</p>}
        {u.mix.status === 'mixing' && <p className="font-mono text-label uppercase tracking-label text-ash">Mixing the soundtrack…</p>}
        {u.mix.status === 'ready' && (
          <p className="font-mono text-label uppercase tracking-label text-ecto">
            Soundtrack ready · {fmtSec(u.mix.buffer.duration * 1000)} · {u.mix.buffer.sampleRate / 1000} kHz
          </p>
        )}
      </div>
      {u.mix.status === 'error' && (
        <ErrorState
          title="The soundtrack could not be mixed"
          whatFailed={u.mix.message}
          dataSafe="You can still export without music."
          onRetry={u.remix}
          retryLabel="Mix again"
        />
      )}
    </div>
  )
}

/* ───────────────────────── Action bar (under the stage / sticky on mobile) ───────────────────────── */

const STAGES: { id: ExportStage; label: string }[] = [
  { id: 'checking', label: 'Checking' },
  { id: 'audio', label: 'Mixing' },
  { id: 'rendering', label: 'Rendering' },
  { id: 'finalizing', label: 'Packing the file' },
  { id: 'validating', label: 'Validating' },
]

export function ActionBar({ u, compact = false, stacked = false }: { u: Unleash; compact?: boolean; stacked?: boolean }) {
  const { exp } = u
  const container = (u.support?.container ?? 'mp4').toUpperCase()
  const needsWrite = !u.script || u.stale
  const running = exp.status === 'running'
  const size = stacked || compact ? 'md' : 'lg'

  const hold = exp.status === 'done' ? holdReason(u.post, u.needsApproval) : null
  const review = u.post.review
  const primary =
    exp.status === 'done' && hold && review?.status === 'draft' ? (
      <StickerButton size={size} block={stacked} icon={<Send strokeWidth={2} />} onClick={() => void u.post.act('submit')}>
        Send for review
      </StickerButton>
    ) : exp.status === 'done' && hold && review?.status === 'pending_review' ? (
      <StickerButton size={size} block={stacked} icon={<Eye strokeWidth={2} />} onClick={u.openReview}>
        Review the reel
      </StickerButton>
    ) : exp.status === 'done' && hold ? (
      <StickerButton size={size} block={stacked} icon={<Download strokeWidth={2} />} disabled disabledReason={hold}>
        Download {exp.result.extension.toUpperCase()}
      </StickerButton>
    ) : exp.status === 'done' ? (
      <a href={exp.url} download={exp.fileName} className="sb" data-variant="primary" data-size={size} data-block={stacked ? '' : undefined}>
        <span className="sb__slab" aria-hidden />
        <span className="sb__face">
          <Download aria-hidden strokeWidth={2} />
          <span className="sb__label">Download {exp.result.extension.toUpperCase()}</span>
        </span>
      </a>
    ) : needsWrite ? (
      <StickerButton size={size} block={stacked} icon={<PenLine strokeWidth={2} />} loading={u.writing} loadingLabel="Writing…" onClick={() => void u.write()}>
        Write the reel
      </StickerButton>
    ) : (
      <StickerButton
        size={size}
        block={stacked}
        icon={<Film strokeWidth={2} />}
        loading={running || u.exportQueued}
        loadingLabel={u.exportQueued ? 'Export queued…' : 'Exporting…'}
        // a wait that ends by itself (voice recording, soundtrack) keeps the button pressable: the press queues the export
        disabled={!!u.blockedReason && !running && !u.exportWaiting}
        disabledReason={u.blockedReason ?? undefined}
        onClick={u.requestExport}
      >
        {exp.status === 'error' && exp.code !== 'cancelled' ? 'Try again' : `Export ${container}`}
      </StickerButton>
    )

  if (compact) {
    // mobile sticky bar: ONE row (primary + one icon action). Voice, progress and reasons live under the stage and in the Export tab.
    const p = exp.status === 'running' ? exp.progress : null
    return (
      <div className="flex flex-col gap-2">
        {running && (
          // the stage progress row is behind this bar on a phone: a thin measured meter rides on the bar itself
          <div className="flex items-center gap-3">
            <Meter className="min-w-0 flex-1" label="Export progress" hideLabel value={p?.fraction ?? 0} max={1} valueText={p ? `Frame ${p.frame} of ${p.frames}` : 'Starting'} size="sm" />
            <span className="whitespace-nowrap font-mono text-micro uppercase tabular-nums tracking-label text-ash">{p ? `Frame ${p.frame} of ${p.frames}` : 'Starting'}</span>
          </div>
        )}
        <div className="flex items-center gap-2 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-1">
          {primary}
          {running || u.exportQueued ? (
            <IconButton label="Cancel export" variant="secondary" icon={<Square strokeWidth={2} />} onClick={u.cancelExport} />
          ) : exp.status === 'error' && u.encodeFails >= 2 && !u.preferWebm ? (
            <IconButton label="Try WebM instead" variant="secondary" icon={<Film strokeWidth={2} />} onClick={() => u.setPreferWebm(true)} />
          ) : (
            u.script &&
            !needsWrite && (
              <IconButton label="Write it again" icon={<RotateCcw strokeWidth={2} />} onClick={() => void u.write()} disabled={u.writing} />
            )
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className={cn('flex gap-3', stacked ? 'flex-col items-stretch' : 'flex-wrap items-center')}>
        {primary}
        {running || u.exportQueued ? (
          <StickerButton variant="secondary" size="md" block={stacked} icon={<Square strokeWidth={2} />} onClick={u.cancelExport}>
            Cancel
          </StickerButton>
        ) : (
          u.script &&
          !needsWrite && (
            <StickerButton variant="ghost" size="md" block={stacked} onClick={() => void u.write()} loading={u.writing} loadingLabel="Writing…">
              Write it again
            </StickerButton>
          )
        )}
        {exp.status === 'error' && u.encodeFails >= 2 && !u.preferWebm && (
          <StickerButton variant="secondary" size="md" block={stacked} onClick={() => u.setPreferWebm(true)}>
            Try WebM
          </StickerButton>
        )}
      </div>
      {/* the reason the primary waits sits right under it, before the longer voice note */}
      <ExportStatus u={u} />
      <VoiceStatus u={u} compact={false} />
    </div>
  )
}

/* ───────────────────────── Voice status (next to Export): what the file will say, honestly ───────────────────────── */

function VoiceStatus({ u, compact }: { u: Unleash; compact: boolean }) {
  const hdStatus = useHdVoice((s) => s.status)
  const hdProgress = useHdVoice((s) => s.progress)
  const muted = useSession((s) => s.muted)
  const v = u.voice
  if (!u.script || u.stale || v.status === 'idle' || u.exp.status === 'running') return null

  const audio = u.plan?.audio
  const loadingModel = hdStatus === 'downloading' || hdStatus === 'loading'
  if (compact) return <VoiceLine u={u} loadingModel={loadingModel} hdProgress={hdProgress} />
  let body: React.ReactNode
  if (v.status === 'checking') {
    body = <p className="font-mono text-micro uppercase tracking-label text-ash">Checking the HD voice…</p>
  } else if (v.status === 'recording') {
    body = (
      <div className="flex flex-col gap-2">
        <RitualLoader
          size="sm"
          layout="inline"
          label="Recording the creature’s lines"
          steps={['Load the voice model', 'Record each line']}
          activeStep={loadingModel ? 0 : 1}
          progress={loadingModel ? hdProgress : v.total > 0 ? v.done / v.total : 0}
          detail={loadingModel ? `Voice model ${Math.round(hdProgress * 100)} percent` : `${v.done} of ${v.total} lines`}
        />
        <StickerButton variant="ghost" size="sm" icon={<Square strokeWidth={2} />} onClick={u.cancelVoice} sound={false}>
          Stop recording
        </StickerButton>
      </div>
    )
  } else if (v.status === 'ready') {
    const mode = audio?.dialogueMode ?? 'none'
    const label = v.result.clips.find((c) => c?.voiceLabel)?.voiceLabel
    body = (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Chip size="sm" tone={mode === 'recorded' ? 'ecto' : mode === 'partial' ? 'candy' : 'neutral'} variant={mode === 'recorded' ? 'solid' : 'soft'}>
            {mode === 'recorded' ? 'Voice in the file' : mode === 'partial' ? 'Voice in part of the file' : 'No voice in the file'}
          </Chip>
          <span className="font-mono text-micro uppercase tabular-nums tracking-label text-dust">
            {v.result.recorded} of {v.result.total} lines{label ? ` · ${label}` : ''}
          </span>
        </div>
        {mode !== 'recorded' && audio && <p className="text-small text-ash">{audio.note}</p>}
        {mode === 'partial' && (
          <StickerButton variant="ghost" size="sm" onClick={u.recordVoice}>
            Record the lines again
          </StickerButton>
        )}
        {muted && mode !== 'none' && <p className="text-small text-ash">Sound is muted, so the preview is silent. The file keeps the voice.</p>}
      </div>
    )
  } else if (v.status === 'unavailable') {
    body = (
      <div className="flex flex-col gap-1.5">
        <Chip size="sm" variant="outline" className="self-start">
          No voice in the file
        </Chip>
        <p className="text-small text-ash">
          {v.reason === 'language'
            ? 'The HD voice speaks English only, so this reel exports with captions, music and effects. Hear it still plays a line in the browser.'
            : hdStatus === 'unsupported'
              ? 'This browser cannot run the HD voice, and the browser voice cannot be recorded. The file gets captions, music and effects.'
              : 'The browser voice cannot be recorded. Turn on the HD voice to put the creature’s lines in the file.'}
        </p>
        {v.reason === 'hd-off' && hdStatus !== 'unsupported' && <EnableHdVoice compact={compact} />}
      </div>
    )
  } else if (v.status === 'cancelled') {
    body = (
      <div className="flex flex-col gap-1.5">
        <p className="text-small text-ash">Recording stopped. The file gets captions, music and effects.</p>
        <StickerButton variant="ghost" size="sm" onClick={u.recordVoice}>
          Record the voice
        </StickerButton>
      </div>
    )
  } else {
    body = (
      <div className="flex flex-col gap-1.5">
        <p role="alert" className="text-small text-candy">
          The HD voice could not record these lines. The file gets captions, music and effects.
        </p>
        <StickerButton variant="ghost" size="sm" icon={<RotateCcw strokeWidth={2} />} onClick={u.recordVoice}>
          Try the voice again
        </StickerButton>
      </div>
    )
  }
  return (
    <div aria-live="polite" className="flex flex-col gap-1.5 border-l-2 border-slab pl-3">
      {body}
    </div>
  )
}

/** Mobile sticky bar: one line. The full explanation lives in the Export tab. */
function VoiceLine({ u, loadingModel, hdProgress }: { u: Unleash; loadingModel: boolean; hdProgress: number }) {
  const v = u.voice
  const mode = u.plan?.audio.dialogueMode ?? 'none'
  const text =
    v.status === 'checking'
      ? 'Checking the HD voice…'
      : v.status === 'recording'
        ? loadingModel
          ? `Loading the voice model, ${Math.round(hdProgress * 100)} percent`
          : `Recording lines, ${v.done} of ${v.total}`
        : v.status === 'ready'
          ? mode === 'recorded'
            ? `Voice in the file, ${v.result.recorded} of ${v.result.total} lines`
            : mode === 'partial'
              ? `Voice in ${v.result.recorded} of ${v.result.total} lines`
              : 'No voice in the file'
          : v.status === 'unavailable'
            ? v.reason === 'language'
              ? 'No voice in the file: English only'
              : 'No voice in the file: HD voice off'
            : v.status === 'cancelled'
              ? 'Recording stopped: captions only'
              : 'The voice could not record: captions only'
  return (
    <div aria-live="polite" className="flex min-h-11 items-center justify-between gap-2">
      <span className={cn('min-w-0 font-mono text-micro uppercase tracking-label', v.status === 'ready' && mode === 'recorded' ? 'text-ecto' : v.status === 'error' ? 'text-candy' : 'text-ash')}>
        {text}
      </span>
      {v.status === 'recording' && (
        <StickerButton variant="ghost" size="sm" onClick={u.cancelVoice} sound={false}>
          Stop
        </StickerButton>
      )}
      {(v.status === 'cancelled' || v.status === 'error') && (
        <StickerButton variant="ghost" size="sm" onClick={u.recordVoice}>
          Record
        </StickerButton>
      )}
    </div>
  )
}

/** Explicit consent before the Kokoro model downloads (hdVoiceDownloadCopy is mandatory copy). */
function EnableHdVoice({ compact }: { compact: boolean }) {
  const mode = useHdVoice((s) => s.mode)
  const status = useHdVoice((s) => s.status)
  const error = useHdVoice((s) => s.error)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <StickerButton variant="secondary" size="md" icon={<AudioLines strokeWidth={2} />} block={compact} className="self-start">
            Enable HD voice
          </StickerButton>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Give the creature a recorded voice</DialogTitle>
            <DialogDescription>{hdVoiceDownloadCopy(mode)}</DialogDescription>
          </DialogHeader>
          <p className="text-small text-ash">Once it is ready, every line of this reel is recorded on this device and mixed into the file.</p>
          <DialogFooter>
            <DialogClose asChild>
              <StickerButton variant="ghost">Not now</StickerButton>
            </DialogClose>
            <StickerButton
              onClick={() => {
                setOpen(false)
                void useHdVoice.getState().enable()
              }}
            >
              Download the voice
            </StickerButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {status === 'error' && error && <p className="text-small text-candy">The voice model did not load. {error}</p>}
    </>
  )
}

/**
 * Export progress, shown full width under the stage while frames render (the stage is where the reel is being made).
 * Under the stage it also carries the short cancelled / failed line, so the result of the button is never off-screen.
 */
export function ExportProgress({ u }: { u: Unleash }) {
  const { exp } = u
  const [, tick] = useState(0)
  // elapsed clock keeps moving between progress events
  useEffect(() => {
    if (exp.status !== 'running') return
    const t = window.setInterval(() => tick((n) => n + 1), 500)
    return () => window.clearInterval(t)
  }, [exp.status])

  if (exp.status === 'error') {
    return (
      <p role="alert" className={cn('text-small', exp.code === 'cancelled' ? 'text-ash' : 'text-candy')}>
        {exp.code === 'cancelled' ? 'Export cancelled. Your reel is unchanged.' : 'Export failed. Your project is still available.'}
      </p>
    )
  }
  if (exp.status !== 'running') return null
  const p = exp.progress
  const at = STAGES.findIndex((s) => s.id === (p?.stage ?? 'checking'))
  const elapsed = (performance.now() - exp.startedAt) / 1000
  return (
    <div aria-live="polite" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-mono text-label uppercase tracking-label text-blood">
          <span aria-hidden className="size-2.5 rounded-full bg-blood animate-pulse motion-off:animate-none" />
          Rec
        </span>
        <ol aria-label="Export steps" className="flex flex-wrap gap-x-3 font-mono text-micro uppercase tracking-label">
          {STAGES.map((s, i) => (
            <li key={s.id} aria-current={i === at ? 'step' : undefined} className={cn('whitespace-nowrap', i < at ? 'text-ecto' : i === at ? 'text-bone' : 'text-dust')}>
              {i < at ? '✓ ' : ''}
              {s.label}
            </li>
          ))}
        </ol>
        <span className="ml-auto whitespace-nowrap font-mono text-micro uppercase tabular-nums tracking-label text-ash">
          {p ? `Frame ${p.frame} of ${p.frames}` : 'Starting'} · {elapsed.toFixed(0)} s{p?.etaMs != null ? `, ~${Math.ceil(p.etaMs / 1000)} s left` : ''}
        </span>
      </div>
      <Meter
        label="Export progress"
        hideLabel
        value={p?.fraction ?? 0}
        max={1}
        valueText={p ? `${STAGES[at]?.label ?? 'Working'}: frame ${p.frame} of ${p.frames}` : 'Starting'}
        size="sm"
      />
    </div>
  )
}

/** Desktop/tablet, under the primary: what happened (done) or what the button is waiting for. Progress is under the stage. */
function ExportStatus({ u }: { u: Unleash }) {
  const { exp } = u
  if (exp.status === 'running' || exp.status === 'error') return null
  // done: the stage stamp and the specimen label already carry the file facts and the Haunt link (said once);
  // a file held by brand review says why the download waits
  if (exp.status === 'done') {
    // a draft or pending file: the primary itself is the next step, so only a final hold explains itself here
    const hold = holdReason(u.post, u.needsApproval)
    const next = u.post.review?.status === 'draft' || u.post.review?.status === 'pending_review'
    return hold && !next ? <p className="text-small text-ash">{hold}</p> : null
  }
  return (
    <p className="text-small text-ash">
      {u.blockedReason && u.script && !u.stale
        ? u.exportQueued
          ? `Export queued: it starts by itself when this is done. ${u.blockedReason}`
          : u.blockedReason
        : u.script && !u.stale
          ? u.plan?.audio.dialogueMode === 'recorded'
            ? 'Voice, captions and music are mixed in. Every frame renders on this device.'
            : 'Captions and music are burned in. Every frame renders on this device.'
          : 'Three hooks arrive first. Nothing renders until you choose.'}
    </p>
  )
}
/* ───────────────────────── Export tab ───────────────────────── */

export function ExportTab({
  u,
  fileHeadingRef,
  reviewHeadingRef,
  showVoice = false,
}: {
  u: Unleash
  fileHeadingRef: RefObject<HTMLHeadingElement | null>
  reviewHeadingRef?: RefObject<HTMLHeadingElement | null>
  showVoice?: boolean
}) {
  const { exp } = u
  return (
    <div className="flex flex-col gap-7">
      <h2 className="font-sans text-heading font-semibold text-bone">Export</h2>

      {showVoice && u.script && !u.stale && (
        <section aria-labelledby="unleash-voice-h" className="flex flex-col gap-3">
          <h3 id="unleash-voice-h" className="font-mono text-label uppercase tracking-label text-ash">
            Voice
          </h3>
          <VoiceStatus u={u} compact={false} />
        </section>
      )}

      <AnimatePresence initial={false}>
        {exp.status === 'done' && (
          <motion.div key="file" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: duration.panel, ease: ease.out }}>
            <ExportedFile u={u} headingRef={fileHeadingRef} reviewHeadingRef={reviewHeadingRef} />
          </motion.div>
        )}
      </AnimatePresence>

      {exp.status === 'error' && exp.code !== 'cancelled' && (
        <ErrorState
          title="Export failed. Your project is still available."
          code={exp.code}
          whatFailed={exp.code === 'unsupported' ? 'This browser cannot encode video.' : exp.message}
          dataSafe="Your script, edits and choices are saved."
          suggestions={exp.code === 'encode_failed' ? ['Try the 720 x 1280 size.', 'Close other heavy tabs and try again.'] : undefined}
          onRetry={u.requestExport}
          retryLabel="Try again"
        />
      )}

      <section aria-labelledby="unleash-endcard-h" className="flex flex-col gap-3">
        <h3 id="unleash-endcard-h" className="font-mono text-label uppercase tracking-label text-ash">
          End card
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-small">
          <dt className="text-ash">Name</dt>
          <dd className="text-bone">{u.baseBrand.name}</dd>
          <dt className="text-ash">Tagline</dt>
          <dd className="text-bone">{u.baseBrand.tagline || 'None'}</dd>
          <dt className="text-ash">Logo</dt>
          <dd className="text-bone">
            {u.baseBrand.logo
              ? 'On the end card and as a corner bug'
              : u.logoPending
                ? 'Loading'
                : u.kit?.logo
                  ? 'Could not be read. The name stands in.'
                  : 'None. The name stands in.'}
          </dd>
          <dt className="text-ash">Button</dt>
          <dd className="text-bone">{u.script?.callToAction || u.baseBrand.cta || 'Written with the script'}</dd>
        </dl>
        {u.brand ? (
          <div className="flex flex-wrap gap-1.5">
            <Chip size="sm" tone="violet">
              {u.brand.name} rules on
            </Chip>
            {u.brand.bannedWords.length > 0 && <Chip size="sm">{u.brand.bannedWords.length} banned words</Chip>}
            {u.brand.restrictions.length > 0 && <Chip size="sm">{u.brand.restrictions.length} restrictions</Chip>}
          </div>
        ) : (
          <p className="text-small text-ash">
            No brand rules yet. The end card uses the product name.{' '}
            <Link to="/brand" className="inline-flex min-h-11 items-center text-bone underline decoration-violet underline-offset-4">
              Set brand rules
            </Link>
          </p>
        )}
        {u.needsApproval && (
          <p className="rounded-panel border border-violet/40 px-3 py-2 text-small text-ash">
            <span className="font-semibold text-bone">Brand review is on.</span> Every export starts as a draft. Only an approved reel can be downloaded or shared.
          </p>
        )}
      </section>

      <section aria-labelledby="unleash-quality-h" className="flex flex-col gap-3">
        <h3 id="unleash-quality-h" className="font-mono text-label uppercase tracking-label text-ash">
          Size
        </h3>
        <ToggleGroup type="single" value={u.quality} onValueChange={(v) => v && u.setQuality(v as Quality)} aria-labelledby="unleash-quality-h" disabled={exp.status === 'running'}>
          {(Object.keys(QUALITY) as Quality[]).map((k) => (
            <ToggleGroupItem key={k} value={k} className="h-11">
              {QUALITY[k].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {u.support &&
          (u.support.supported ? (
            <details className="text-small text-ash">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-bone underline decoration-slab underline-offset-4">
                {(u.support.container ?? 'mp4').toUpperCase()} file, made on this device
              </summary>
              <p className="pt-1">
                {u.support.note} Codecs: {u.support.videoCodec}
                {u.support.audioCodec ? ` + ${u.support.audioCodec}` : ''}.
              </p>
            </details>
          ) : (
            <p className="text-small text-candy">This browser cannot encode video. Try current Chrome, Edge or Safari.</p>
          ))}
        {u.preferWebm && (
          <Chip size="sm" tone="candy" onRemove={() => u.setPreferWebm(false)} removeLabel="Go back to MP4">
            WebM fallback on
          </Chip>
        )}
      </section>

      <SavedReels u={u} />

      {exp.status !== 'done' && (
        <section aria-labelledby="unleash-share-h" className="flex flex-col gap-2">
          <h3 id="unleash-share-h" className="font-mono text-label uppercase tracking-label text-ash">
            Public link
          </h3>
          <StickerButton variant="ghost" icon={<Share2 strokeWidth={1.75} />} disabled disabledReason="Export an MP4 first." className="self-start">
            Share publicly
          </StickerButton>
          <p className="text-small text-dust">Export an MP4 first. Then share it as a public page with a link and a QR code.</p>
        </section>
      )}
    </div>
  )
}

/**
 * Export tab after success. The signature moment (stamp + file facts) happens on the stage label; here the file is a
 * small poster with a Play control, so a second 9:16 never competes with the stage.
 */
function ExportedFile({ u, headingRef, reviewHeadingRef }: { u: Unleash; headingRef: RefObject<HTMLHeadingElement | null>; reviewHeadingRef?: RefObject<HTMLHeadingElement | null> }) {
  const [open, setOpen] = useState(false)
  if (u.exp.status !== 'done') return null
  const { result: r, url, posterUrl, fileName } = u.exp
  return (
    <section aria-labelledby="unleash-file-h" className="flex flex-col gap-3 rounded-panel border border-slab bg-crypt p-3">
      <div className="flex items-start gap-3">
        <div className="aspect-[9/16] w-16 shrink-0 overflow-hidden rounded-stamp border-2 border-bone/70 bg-void">
          {posterUrl && <img src={posterUrl} alt="" className="size-full object-cover" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 id="unleash-file-h" ref={headingRef} tabIndex={-1} className="font-sans text-body font-semibold text-bone outline-none">
            Your reel is ready
          </h3>
          <p className="break-all font-mono text-micro text-dust">{fileName}</p>
          <p className="font-mono text-micro uppercase tabular-nums tracking-label text-ash">
            {r.extension.toUpperCase()} · {fmtBytes(r.byteLength)} · {fmtSec(r.durationMs)}
          </p>
        </div>
      </div>
      {[...r.warnings, ...(u.exp.warning ? [u.exp.warning] : [])].map((w) => (
        <p key={w} className="text-small text-candy">
          {w}
        </p>
      ))}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <StickerButton variant="secondary" size="md" icon={<Play strokeWidth={2} />} className="self-start">
            Watch the file
          </StickerButton>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>The exported reel</DialogTitle>
            <DialogDescription>This is the file itself, played by the browser, not the preview.</DialogDescription>
          </DialogHeader>
          <video src={url} poster={posterUrl} controls playsInline autoPlay className="mx-auto aspect-[9/16] max-h-[65dvh] rounded-sticker border-2 border-bone/70 bg-void" aria-label="The exported reel" />
        </DialogContent>
      </Dialog>
      {(u.needsApproval || u.post.review) && <ReviewPanel post={u.post} headingRef={reviewHeadingRef} submitHere={false} className="mt-2" />}
      <SharePanel post={u.post} video={r.blob} input={u.shareInput} hold={holdReason(u.post, u.needsApproval)} className="mt-2 border-t border-slab pt-4" />
    </section>
  )
}
function SavedReels({ u }: { u: Unleash }) {
  return (
    <section aria-labelledby="unleash-saved-h" className="flex flex-col gap-3">
      <h3 id="unleash-saved-h" className="font-mono text-label uppercase tracking-label text-ash">
        Saved reels
      </h3>
      {u.saved === null ? (
        <div className="h-16 animate-pulse rounded-panel bg-tomb motion-off:animate-none" aria-label="Loading saved reels" />
      ) : u.saved.length === 0 ? (
        <EmptyState size="md" layout="row" sigil="unleash" title="No reels yet." description="The first one is one click away." />
      ) : (
        <ul className="flex flex-col gap-2">
          {u.saved.slice(0, 8).map((r) => (
            <SavedRow key={r.id} r={r} u={u} onDownload={() => u.downloadSaved(r)} />
          ))}
        </ul>
      )}
    </section>
  )
}

function SavedRow({ r, u, onDownload }: { r: ReelRecord; u: Unleash; onDownload: () => Promise<boolean> }) {
  const thumb = useImageUrl(r.thumbnailBlobId ? { kind: 'blob', blobId: r.thumbnailBlobId } : null)
  const [gone, setGone] = useState(false)
  // the file just exported shares its review and link state with the Export panel above
  const current = u.exp.status === 'done' && u.exp.reelId === r.id
  const own = useReelPost(current ? null : r.id, u.needsApproval)
  const post = current ? u.post : own
  const hold = holdReason(post, u.needsApproval)
  const label = cardFor(r.format).label
  return (
    <li className="flex items-start gap-3 rounded-panel border border-slab bg-crypt p-2">
      <div className="aspect-[9/16] w-12 shrink-0 overflow-hidden rounded-stamp border border-slab bg-void">{thumb && <img src={thumb} alt="" className="size-full object-cover" />}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-small font-medium text-bone">{label}</span>
          {post.review && (
            <Chip size="sm" tone={REVIEW_TONE[post.review.status]}>
              {REVIEW_LABEL[post.review.status]}
            </Chip>
          )}
          {post.share && (
            <Chip size="sm" tone="ecto" variant="outline">
              Shared
            </Chip>
          )}
        </p>
        <p className="font-mono text-micro uppercase tracking-label text-dust">
          {HOOK_LABEL[r.hookStyle]} · {new Date(r.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
          {new Date(r.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
        </p>
        {gone && <p className="text-small text-candy">This file is gone. Export it again.</p>}
        <div className="flex flex-wrap gap-2">
          {!current && <SavedReelDialog r={r} u={u} post={post} hold={hold} label={label} />}
          <StickerButton
            variant="secondary"
            size="sm"
            icon={<Download strokeWidth={2} />}
            aria-label={`Download ${label} reel`}
            disabled={!!hold}
            disabledReason={hold ?? undefined}
            onClick={async () => {
              const ok = await onDownload()
              if (!ok) {
                setGone(true)
                toast.error('This file is gone. Export it again.')
              }
            }}
          >
            Get
          </StickerButton>
        </div>
      </div>
    </li>
  )
}

/** A saved reel after a reload: watch the stored file, finish its brand review, share or unshare it. */
function SavedReelDialog({ r, u, post, hold, label }: { r: ReelRecord; u: Unleash; post: ReelPost; hold: string | null; label: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <StickerButton variant="ghost" size="sm" aria-label={`Open the ${label} reel to review or share it`}>
          Open
        </StickerButton>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{label} reel</DialogTitle>
          <DialogDescription>The stored file, played by the browser. Review and sharing act on this exact file.</DialogDescription>
        </DialogHeader>
        {open && <SavedReelBody r={r} u={u} post={post} hold={hold} />}
      </DialogContent>
    </Dialog>
  )
}

function SavedReelBody({ r, u, post, hold }: { r: ReelRecord; u: Unleash; post: ReelPost; hold: string | null }) {
  const [file, setFile] = useState<{ blob: Blob; url: string } | null | 'gone'>(null)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  useEffect(() => {
    let url: string | null = null
    let alive = true
    void (r.videoBlobId ? db.blobs.get(r.videoBlobId) : Promise.resolve(undefined))
      .then((rec) => {
        if (!alive) return
        if (!rec) return setFile('gone')
        url = URL.createObjectURL(rec.blob)
        setFile({ blob: rec.blob, url })
      })
      .catch(() => alive && setFile('gone'))
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [r.videoBlobId])
  const cast = r.creatureIds.map((id) => creatures.find((c) => c.id === id))
  const star = cast[0]
  const demo = cast.some((c) => !!(c?.isDemo || (c && products[c.productId]?.isDemo)))
  const input = star ? shareInputFor({ script: r.script, star, demo, brandName: u.brand?.name }) : null
  if (file === 'gone') return <p className="text-small text-candy">This file is gone from this device. Export it again.</p>
  return (
    <div className="flex flex-col gap-5">
      {file ? (
        <video src={file.url} controls playsInline className="mx-auto aspect-[9/16] max-h-[50dvh] rounded-sticker border-2 border-bone/70 bg-void" aria-label={`The stored ${cardFor(r.format).label} reel`} />
      ) : (
        <div role="img" aria-label="Loading the stored file" className="mx-auto aspect-[9/16] h-[50dvh] max-h-80 animate-pulse rounded-sticker bg-tomb motion-off:animate-none" />
      )}
      {post.review && <ReviewPanel post={post} />}
      <SharePanel post={post} video={file ? file.blob : null} input={input} hold={hold} />
    </div>
  )
}
