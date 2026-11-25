import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, Copy, Download, Scissors, TriangleAlert } from 'lucide-react'
import { ArchetypeGlyph } from '@/cards/glyphs'
import { getPersonality } from '@shared/personalities'
import { Chip } from '@/components/ui/Chip'
import { Panel } from '@/components/ui/Panel'
import { StickerButton } from '@/components/ui/StickerButton'
import { USER_SPEAKER, visibleText, type SeanceSession, type TranscriptEntry } from '@/engine/seance'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { COPY, intentLabel, meantLabel, reactionText, sourceLabel } from './copy'
import { isInterrupted } from './cutState'
import type { VoiceMeta } from './stageState'
import type { NoteRow } from './useSeanceTable'

const LANG: Record<string, string> = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' }

/** Honest provenance of a line. Caution tones are not errors: offline is a normal, labelled mode. */
export function SourceBadge({ entry }: { entry: Pick<TranscriptEntry, 'source' | 'moderation'> }) {
  if (entry.source === 'user') return null
  const rewritten = entry.moderation?.action === 'rewritten'
  const tone = rewritten || entry.source === 'refusal' || entry.source === 'fallback' ? 'candy' : entry.source === 'offline' ? 'violet' : entry.source === 'live' ? 'ecto' : 'neutral'
  return (
    <Chip size="sm" tone={tone} icon={entry.source === 'fallback' || entry.source === 'refusal' || rewritten ? <TriangleAlert aria-hidden /> : undefined} data-source-badge>
      {sourceLabel(entry)}
    </Chip>
  )
}

function Row({ entry, transcript, names, glyphs, voice }: { entry: TranscriptEntry; transcript: readonly TranscriptEntry[]; names: Map<string, string>; glyphs: Map<string, string>; voice?: VoiceMeta }) {
  const user = entry.speaker === USER_SPEAKER
  const target = entry.targetId ? (entry.targetId === USER_SPEAKER ? 'you' : names.get(entry.targetId)) : undefined
  // the engine marks cutAt when it plans the next turn: the row only says "cut off" once the interrupter has a line of its own
  const cut = isInterrupted(transcript, entry)
  const glyph = glyphs.get(entry.speaker)
  return (
    <li
      data-entry-id={entry.id}
      data-speaker={entry.speaker}
      data-source={entry.source}
      data-intent={user ? 'user' : (entry.intent ?? '')}
      data-reply-to={entry.replyTo ?? ''}
      data-cut={cut ? 'true' : undefined}
      className={cn('flex flex-col gap-1.5 rounded-panel border px-3.5 py-3', user ? 'border-violet/50 bg-violet/10' : 'border-slab bg-tomb/40')}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {glyph && <ArchetypeGlyph name={glyph} size={16} className="shrink-0 text-ash" />}
        <span className="font-sans text-small font-semibold text-bone">{user ? COPY.transcript.you : entry.speakerName}</span>
        <span className="font-mono text-micro uppercase tracking-label text-dust">{target ? `to ${target}` : COPY.transcript.toTable}</span>
        {!user && (
          <Chip size="sm" tone="neutral">
            {entry.source === 'offline' ? meantLabel(entry.intent) : intentLabel(entry.intent)}
          </Chip>
        )}
        <SourceBadge entry={entry} />
        {cut && (
          <Chip size="sm" tone="candy" icon={<Scissors aria-hidden />}>
            {COPY.transcript.cutOff}
          </Chip>
        )}
      </div>
      <p lang={entry.language ? LANG[entry.language] : undefined} className="text-body leading-snug text-bone" title={voice ? `${voice.voiceLabel}${voice.captionsOnly ? ', captions only' : ''}` : undefined}>
        {user ? entry.text : visibleText(entry)}
      </p>
      {entry.reactions.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={COPY.transcript.reactionsLabel}>
          {entry.reactions.map((r) => (
            <li key={r.id} className="font-mono text-micro uppercase tracking-label text-ash">
              {'* '}
              {reactionText(r.creatureName, r.label)}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

export interface TranscriptProps {
  session: SeanceSession
  notes: NoteRow[]
  entryVoice: Record<string, VoiceMeta>
  onCopy(): void
  onSave(): void
  /** the last spirit answer came from the offline spirit: say what that means, honestly */
  offline?: boolean
  className?: string
}

/** The transcript: every line, captioned, with who it was aimed at and where it came from. The list itself is not live (the sr-only log is). */
export function Transcript({ session, notes, entryVoice, onCopy, onSave, offline, className }: TranscriptProps) {
  const reduced = useReducedMotion()
  const scroller = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(true)
  const [unseen, setUnseen] = useState(false)
  const names = useMemo(() => new Map(session.creatures.map((c) => [c.id, c.name])), [session.creatures])
  const glyphs = useMemo(() => new Map(session.creatures.map((c) => [c.id, getPersonality(c.personality).archetypeGlyph])), [session.creatures])
  const count = session.transcript.length
  const empty = count === 0 && notes.length === 0
  // the full offline note shows first; once the table gets talking it folds to one sentence (the chip and every row badge
  // still say "Offline spirit"). The user's own choice wins over the automatic fold.
  const [noteOpen, setNoteOpen] = useState<boolean | null>(null)
  const noteFolded = noteOpen === null ? count >= 3 : !noteOpen
  const noteId = useId()

  // keep creatures that have left the table named in old rows
  const known = useRef(new Map<string, string>())
  names.forEach((v, k) => known.current.set(k, v))
  session.transcript.forEach((e) => known.current.set(e.speaker, e.speakerName))

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (following) el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
    else setUnseen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, notes.length])

  useEffect(() => {
    if (following) setUnseen(false)
  }, [following])

  const onScroll = () => {
    const el = scroller.current
    if (el) setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
  }

  const items: Array<{ key: string; node: React.ReactNode }> = []
  const notesAt = (i: number) => notes.filter((n) => n.afterIndex === i)
  const pushNotes = (i: number) =>
    notesAt(i).forEach((n) =>
      items.push({
        key: n.id,
        node: (
          <li key={n.id} data-note className={cn('flex items-start gap-2 rounded-panel border border-dashed px-3 py-2 text-small', n.tone === 'warn' ? 'border-candy/50 text-candy' : 'border-rune text-ash')}>
            {n.tone === 'warn' && <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />}
            <span>{n.text}</span>
          </li>
        ),
      }),
    )
  pushNotes(0)
  session.transcript.forEach((e, i) => {
    items.push({ key: e.id, node: <Row key={e.id} entry={e} transcript={session.transcript} names={known.current} glyphs={glyphs} voice={entryVoice[e.id]} /> })
    pushNotes(i + 1)
  })

  return (
    <div className={cn('flex min-h-0 flex-col gap-3', className)} data-transcript>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-heading text-bone">
          {COPY.transcript.title}
          <span className="ml-2 font-mono text-label font-normal text-dust tabular-nums">{count}</span>
        </h2>
        <div className="flex items-center gap-2">
          <StickerButton variant="secondary" size="sm" icon={<Copy />} disabled={count === 0} disabledReason={COPY.transcript.empty} onClick={onCopy} sound={false}>
            {COPY.transcript.copy}
          </StickerButton>
          <StickerButton variant="secondary" size="sm" icon={<Download />} disabled={count === 0} disabledReason={COPY.transcript.empty} onClick={onSave} sound={false}>
            {COPY.transcript.save}
          </StickerButton>
        </div>
      </div>
      {offline && (
        <Panel variant="specimen" padding="sm" role="note" data-offline-note data-folded={noteFolded} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-label font-bold uppercase tracking-label">{COPY.offline.noteTitle}</p>
            <button
              type="button"
              aria-expanded={!noteFolded}
              aria-controls={noteId}
              onClick={() => setNoteOpen(noteFolded)}
              className="-my-2 -mr-1 min-h-11 rounded-control px-2 font-mono text-micro font-bold uppercase tracking-label text-void/70 underline underline-offset-2 hover:text-void"
            >
              {noteFolded ? COPY.offline.noteMore : COPY.offline.noteLess}
            </button>
          </div>
          <p id={noteId} className="text-small leading-snug">
            {noteFolded ? COPY.offline.noteShort : COPY.offline.note}
          </p>
        </Panel>
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="h-full min-h-40 overflow-y-auto pr-1" tabIndex={-1}>
          {empty ? (
            <p className="rounded-panel border border-dashed border-rune px-4 py-6 text-center text-small text-ash">{COPY.transcript.empty}</p>
          ) : (
            <ul role="list" className="flex flex-col gap-2.5">
              {items.map((it) => it.node)}
            </ul>
          )}
        </div>
        {!following && unseen && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
            <StickerButton
              className="pointer-events-auto"
              size="sm"
              icon={<ArrowDown />}
              sound={false}
              onClick={() => {
                const el = scroller.current
                el?.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
                setFollowing(true)
              }}
            >
              {COPY.transcript.jump}
            </StickerButton>
          </div>
        )}
      </div>
    </div>
  )
}

/** One permanent, visually hidden live region: each line and reaction is announced once, whatever sheet is open. */
export function SrLog({ items }: { items: Array<{ id: string; text: string }> }) {
  return (
    <div role="log" aria-live="polite" aria-relevant="additions" aria-label="Séance log" className="sr-only" data-sr-log>
      {items.map((t) => (
        <p key={t.id}>{t.text}</p>
      ))}
    </div>
  )
}
