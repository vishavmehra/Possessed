import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Square, VolumeX } from 'lucide-react'
import { GRAVEYARD_NOTICE, type GhostProduct } from '@shared/graveyard'
import { getPersonality } from '@shared/personalities'
import { cn } from '@/lib/utils'
import { IconButton } from '@/components/ui/IconButton'
import { Meter } from '@/components/ui/Meter'
import { Panel } from '@/components/ui/Panel'
import { StickerButton } from '@/components/ui/StickerButton'
import { Stamp } from '@/components/ui/Stamp'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { COPY } from './copy'
import type { MemoirApi, MemoirLanguage } from './useMemoir'

/* ------------------------------------------------------------------ headstone */

/**
 * The chosen grave's headstone, large: name, years and epitaph carved on the stone, with a paper tag taped to it
 * for the facts (cause of death, who speaks, what it was) and the fictional label.
 */
export function HeadstoneRecord({ ghost, language, onPrev, onNext, onLower }: { ghost: GhostProduct; language: MemoirLanguage; onPrev: () => void; onNext: () => void; onLower: () => void }) {
  const persona = getPersonality(ghost.personality)
  return (
    <article aria-labelledby="gy-record-title" className="flex flex-col">
      <div className="gy-headstone">
        <h2 id="gy-record-title" className="gy-headstone__name font-display text-title text-bone">
          {ghost.name}
        </h2>
        <p className="font-mono text-label uppercase tracking-label text-ash">{ghost.era.replace('-', ' - ')}</p>
        <span className="gy-headstone__rule" aria-hidden />
        <p className="gy-headstone__epitaph font-sans text-lead italic text-bone">{ghost.epitaph}</p>
        <div className="gy-headstone__nav">
          <IconButton label={COPY.prevGhost} icon={<ChevronLeft strokeWidth={1.75} />} variant="ghost" onClick={onPrev} />
          <StickerButton variant="ghost" size="sm" onClick={onLower}>
            {COPY.lower}
          </StickerButton>
          <IconButton label={COPY.nextGhost} icon={<ChevronRight strokeWidth={1.75} />} variant="ghost" onClick={onNext} />
        </div>
      </div>

      <Panel variant="specimen" padding="sm" tape="tr" className="gy-tag -mt-3 ml-3 mr-1 rotate-[0.6deg]">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-small">
          <dt className="font-mono text-label uppercase tracking-label text-void/70">{COPY.record.cause}</dt>
          <dd className="font-sans font-medium text-void">{ghost.causeOfDeath}</dd>
          <dt className="font-mono text-label uppercase tracking-label text-void/70">{COPY.record.voice}</dt>
          <dd className="font-sans font-medium text-void">{persona.name}</dd>
          <dt className="font-mono text-label uppercase tracking-label text-void/70">{COPY.record.kind}</dt>
          <dd className="font-sans font-medium text-void">{ghost.productType}</dd>
        </dl>
        <div className="mt-3 flex items-start justify-between gap-3 border-t-2 border-dashed border-void/30 pt-3">
          <p className="max-w-[34ch] font-sans text-small text-void">{GRAVEYARD_NOTICE[language]}</p>
          <Stamp tone="violet" size="sm" rotate={-5} className="shrink-0">
            {COPY.fictionalStamp}
          </Stamp>
        </div>
      </Panel>

    </article>
  )
}

/* ------------------------------------------------------------------ speak bar */

const toolLabel = 'font-mono text-label uppercase tracking-label text-ash'

/**
 * The caption and the controls. On phones it is the sticky bar above the dock, so the line being spoken and the
 * play button are always on screen; on desktop it is a normal panel.
 */
export function SpeakBar({ ghost, memoir, muted }: { ghost: GhostProduct; memoir: MemoirApi; muted: boolean }) {
  const { snap, lines } = memoir
  const total = lines.length
  const status = snap.status
  const shown = status === 'idle' ? null : lines[Math.max(0, snap.index)]
  const primary =
    status === 'idle'
      ? { label: COPY.memoir.listen, icon: <Play />, run: () => memoir.play(0), variant: 'primary' as const }
      : status === 'speaking'
        ? { label: COPY.memoir.pause, icon: <Pause />, run: memoir.pause, variant: 'secondary' as const }
        : status === 'paused'
          ? { label: COPY.memoir.resume, icon: <Play />, run: memoir.resume, variant: 'primary' as const }
          : { label: COPY.memoir.again, icon: <RotateCcw />, run: () => memoir.play(0), variant: 'primary' as const }

  return (
    <section
      aria-label={`${ghost.name}: ${COPY.memoir.heading}`}
      className={cn(
        'flex flex-col gap-3',
        'max-lg:sticky max-lg:bottom-(--shell-inset-bottom) max-lg:z-(--z-hud) max-lg:-mx-(--gutter) max-lg:border-t-2 max-lg:border-ink max-lg:bg-void/95 max-lg:px-(--gutter) max-lg:py-3',
        'lg:rounded-panel lg:border lg:border-slab lg:bg-crypt lg:p-5',
      )}
    >
      <div className="gy-caption-wrap">
        <p className={cn(toolLabel, 'mb-1.5 flex items-center gap-2')}>
          <span>{status === 'idle' ? COPY.memoir.heading : COPY.memoir.lineOf(Math.max(0, snap.index) + 1, total)}</span>
          {muted && (
            <span className="inline-flex items-center gap-1 text-candy">
              <VolumeX size={13} strokeWidth={1.75} aria-hidden /> Muted
            </span>
          )}
        </p>
        <p aria-live="polite" aria-atomic="true" className={cn('gy-caption font-sans text-bone', status === 'idle' && 'text-ash')}>
          {status === 'done' ? COPY.memoir.done : (shown ?? COPY.memoir.idle)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <StickerButton variant={primary.variant} size="md" icon={primary.icon} onClick={primary.run} sound={false} className="max-lg:flex-1">
          {primary.label}
        </StickerButton>
        <IconButton
          label={COPY.memoir.prevLine}
          icon={<ChevronLeft strokeWidth={1.75} />}
          variant="secondary"
          disabled={status === 'idle' || snap.index <= 0}
          onClick={() => memoir.seek(snap.index - 1)}
        />
        <IconButton
          label={COPY.memoir.nextLine}
          icon={<ChevronRight strokeWidth={1.75} />}
          variant="secondary"
          disabled={status === 'idle' || snap.index >= total - 1}
          onClick={() => memoir.seek(snap.index + 1)}
        />
        <IconButton label={COPY.memoir.stop} icon={<Square strokeWidth={1.75} />} variant="ghost" disabled={status === 'idle'} onClick={memoir.stop} />
      </div>

      <Meter
        label={COPY.memoir.progress(snap.heard, total)}
        value={snap.heard}
        max={Math.max(1, total)}
        valueText={COPY.memoir.progress(snap.heard, total)}
        tone="violet"
        size="sm"
        hideLabel
        showValue={false}
        className="max-lg:hidden"
      />
    </section>
  )
}

/* ------------------------------------------------------------------ transcript */

export function Transcript({
  ghost,
  memoir,
  requested,
  onLanguage,
  muted,
}: {
  ghost: GhostProduct
  memoir: MemoirApi
  requested: MemoirLanguage
  onLanguage: (l: MemoirLanguage) => void
  muted: boolean
}) {
  const { snap, lines, voice, support } = memoir
  const hasHinglish = Boolean(ghost.memoir.hinglish)
  const fellBack = requested === 'hinglish' && memoir.language === 'en'
  return (
    <section aria-labelledby="gy-transcript" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="gy-transcript" className="font-sans text-heading text-bone">
          {COPY.memoir.transcript}
        </h3>
        <ToggleGroup
          type="single"
          aria-label={COPY.memoir.language}
          value={memoir.language}
          onValueChange={(v) => (v === 'en' || v === 'hinglish') && onLanguage(v)}
        >
          <ToggleGroupItem value="en">{COPY.memoir.en}</ToggleGroupItem>
          <ToggleGroupItem value="hinglish" disabled={!hasHinglish} aria-label={hasHinglish ? COPY.memoir.hinglish : `${COPY.memoir.hinglish} (not written for this ghost)`}>
            {COPY.memoir.hinglish}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <ol className="flex flex-col gap-1">
        {lines.map((line, i) => {
          const current = snap.status !== 'idle' && i === snap.index
          const told = i < snap.heard && !current
          return (
            <li key={`${memoir.language}-${i}`}>
              <button
                type="button"
                aria-current={current ? 'step' : undefined}
                onClick={() => memoir.seek(i)}
                className={cn(
                  'group flex min-h-11 w-full items-start gap-3 rounded-control border-l-[3px] px-3 py-2 text-left font-sans text-body leading-snug transition-colors duration-150',
                  current ? 'border-ecto bg-tomb text-bone' : 'border-slab text-ash hover:bg-tomb/60 hover:text-bone',
                  told && 'border-rune',
                )}
              >
                <span className="mt-0.5 shrink-0 font-mono text-label tabular-nums text-dust" aria-hidden>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span>{line}</span>
              </button>
            </li>
          )
        })}
      </ol>

      <div className="flex flex-col gap-1.5 border-t border-slab pt-3 font-sans text-small text-ash" role="status">
        {fellBack && <p className="text-candy">{COPY.memoir.noHinglish}</p>}
        {memoir.language === 'hinglish' && support?.reason && <p className={support.audible ? 'text-ash' : 'text-candy'}>{support.reason}</p>}
        {muted && <p>{COPY.memoir.mutedNote}</p>}
        {snap.captionsOnly && <p className="text-candy">{COPY.memoir.captionsOnly}</p>}
        {voice ? (
          <>
            <p className="font-mono text-label uppercase tracking-label text-ash">
              Voice: {voice.label} ({voice.engineId})
            </p>
            <p>{COPY.sync[voice.syncQuality]}</p>
            {voice.note && <p>{voice.note}</p>}
          </>
        ) : (
          <p>{COPY.memoir.ready}</p>
        )}
      </div>
    </section>
  )
}
