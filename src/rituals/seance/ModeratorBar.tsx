import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Flame, MessageSquareText, Pause, Play, Send, Settings2, Square, TriangleAlert } from 'lucide-react'
import { Chip } from '@/components/ui/Chip'
import { Input, Label } from '@/components/ui/input'
import { Panel } from '@/components/ui/Panel'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StickerButton } from '@/components/ui/StickerButton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { MAX_INTERJECTION_CHARS, MAX_TOPIC_CHARS, type OrderMode, type SeanceMode, type SeanceSession } from '@/engine/seance'
import { cn } from '@/lib/utils'
import { COPY, beginDisabledReason, endDisabledReason, transportAction, transportLabel, type TransportAction } from './copy'
import type { ActionResult } from './useSeanceTable'

/** After End the old button is disabled and Convene takes its place: put keyboard focus on the new one (two frames, so React has committed). */
export function focusTransportSoon(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-transport]')?.focus()))
}

export interface ModeratorProps {
  session: SeanceSession
  roundOver: boolean
  onTransport(action: TransportAction): void
  onEnd(): void
  onInterject(text: string, to?: string): ActionResult
  onTopic(text: string): ActionResult
  onConfig(patch: { mode?: SeanceMode; orderMode?: OrderMode }): void
}

/* ───────────────────────── transport: ONE stable primary button (focus survives Begin → Pause → Resume) ───────────────────────── */

export function TransportMain({ session, roundOver, onTransport, size = 'lg', block, short }: Pick<ModeratorProps, 'session' | 'roundOver' | 'onTransport'> & { size?: 'md' | 'lg'; block?: boolean; /** phones: the short convene label */ short?: boolean }) {
  const action = transportAction(session.status, roundOver)
  const reason = action === 'begin' || action === 'again' ? beginDisabledReason({ seated: session.creatures.length, unhushed: session.creatures.filter((c) => !c.muted).length, status: session.status }) : undefined
  const icon = action === 'pause' ? <Pause /> : action === 'resume' || action === 'begin' ? <Play /> : <Flame />
  return (
    <StickerButton
      variant={action === 'pause' ? 'secondary' : 'primary'}
      size={size}
      block={block}
      icon={icon}
      sound={false}
      disabled={!!reason}
      disabledReason={reason}
      onClick={() => onTransport(action)}
      data-transport={action}
    >
      {transportLabel(action, short)}
    </StickerButton>
  )
}

export function TransportButtons({ session, roundOver, onTransport, onEnd, className }: Pick<ModeratorProps, 'session' | 'roundOver' | 'onTransport' | 'onEnd'> & { className?: string }) {
  const endReason = endDisabledReason(session.status, session.round)
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <TransportMain session={session} roundOver={roundOver} onTransport={onTransport} />
      <StickerButton
        variant="ghost"
        icon={<Square />}
        sound={false}
        disabled={!!endReason}
        disabledReason={endReason}
        onClick={() => {
          onEnd()
          focusTransportSoon()
        }}
        aria-label={COPY.transport.endLabel}
      >
        {COPY.transport.end}
      </StickerButton>
    </div>
  )
}

/* ───────────────────────── interject ───────────────────────── */

export function InterjectForm({ session, onInterject, onSent, className }: Pick<ModeratorProps, 'session' | 'onInterject'> & { /** called after an accepted line (the phone sheet closes so the reply can be watched) */ onSent?: () => void; className?: string }) {
  const id = useId()
  const [text, setText] = useState('')
  const [to, setTo] = useState('all')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const errRef = useRef<HTMLParagraphElement>(null)
  const ended = session.status === 'ended'
  const empty = text.trim().length === 0
  // a creature that left the table can no longer be addressed
  const target = to !== 'all' && session.creatures.some((c) => c.id === to) ? to : 'all'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (ended || empty) return
    const r = onInterject(text, target === 'all' ? undefined : target)
    if (r.ok) {
      setText('')
      setError(null)
      onSent?.()
    } else {
      setError(r.message)
      // the alert can sit below the fold on a short desktop viewport: bring it in (no smooth scroll, so reduced motion is honoured)
      requestAnimationFrame(() => errRef.current?.scrollIntoView({ block: 'nearest' }))
    }
    inputRef.current?.focus({ preventScroll: true })
  }

  return (
    <form onSubmit={submit} className={cn('flex flex-col gap-2', className)} noValidate>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <Label htmlFor={`${id}-say`}>{COPY.moderator.sayLabel}</Label>
        <span className="font-mono text-micro text-dust tabular-nums" aria-hidden>
          {text.length}/{MAX_INTERJECTION_CHARS}
        </span>
      </div>
      <div className="flex flex-wrap items-stretch gap-2.5 sm:flex-nowrap">
        <Input
          ref={inputRef}
          id={`${id}-say`}
          value={text}
          maxLength={MAX_INTERJECTION_CHARS}
          disabled={ended}
          placeholder={COPY.moderator.sayPlaceholder}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : `${id}-hint`}
          onChange={(e) => {
            setText(e.target.value)
            if (error) setError(null)
          }}
          className="min-w-0 flex-1 basis-full sm:basis-auto"
        />
        <Select value={target} onValueChange={setTo} disabled={ended}>
          <SelectTrigger aria-label={COPY.moderator.to} className="w-full sm:w-52">
            <SelectValue className="block! min-w-0 truncate text-left" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{COPY.moderator.everyone}</SelectItem>
            {session.creatures.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <StickerButton type="submit" variant="secondary" icon={<Send />} disabled={ended || empty} disabledReason={ended ? COPY.moderator.ended : empty ? COPY.moderator.typeFirst : undefined} sound={false}>
          {COPY.moderator.send}
        </StickerButton>
      </div>
      {error ? (
        <p id={`${id}-err`} ref={errRef} role="alert" className="flex items-start gap-1.5 text-small text-candy" data-interject-error>
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />
          <span>{error}</span>
        </p>
      ) : (
        <p id={`${id}-hint`} className="text-small leading-snug text-dust">
          {COPY.moderator.hint}
        </p>
      )}
    </form>
  )
}

/* ───────────────────────── topic and table rules ───────────────────────── */

export function TopicEditor({ session, onTopic, onDone, idPrefix }: Pick<ModeratorProps, 'session' | 'onTopic'> & { onDone?: () => void; idPrefix: string }) {
  const [text, setText] = useState(session.topic)
  const [error, setError] = useState<string | null>(null)
  const ended = session.status === 'ended'
  const apply = (value: string) => {
    const r = onTopic(value)
    if (r.ok) {
      setError(null)
      onDone?.()
    } else setError(r.message)
  }
  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        apply(text)
      }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={`${idPrefix}-topic`}>{COPY.moderator.topic}</Label>
        <span className="font-mono text-micro text-dust tabular-nums" aria-hidden>
          {text.length}/{MAX_TOPIC_CHARS}
        </span>
      </div>
      <Input
        id={`${idPrefix}-topic`}
        value={text}
        maxLength={MAX_TOPIC_CHARS}
        disabled={ended}
        placeholder={COPY.moderator.topicPlaceholder}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${idPrefix}-topic-err` : undefined}
        onChange={(e) => {
          setText(e.target.value)
          if (error) setError(null)
        }}
      />
      {error && (
        <p id={`${idPrefix}-topic-err`} role="alert" className="flex items-start gap-1.5 text-small text-candy">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />
          <span>{error}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label={COPY.moderator.topicIdeasLabel}>
        {COPY.moderator.topicIdeas.map((idea) => (
          <Chip
            key={idea}
            className="coarse:min-h-11"
            onClick={() => {
              setText(idea)
              apply(idea)
            }}
            disabled={ended}
          >
            {idea}
          </Chip>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <StickerButton type="submit" size="sm" variant="secondary" disabled={ended} sound={false} className="coarse:min-h-11">
          {COPY.moderator.topicSet}
        </StickerButton>
        {session.topic && (
          <StickerButton
            type="button"
            size="sm"
            variant="ghost"
            disabled={ended}
            sound={false}
            onClick={() => {
              setText('')
              apply('')
            }}
          >
            {COPY.moderator.topicClear}
          </StickerButton>
        )}
      </div>
    </form>
  )
}

export function RulesEditor({ session, onConfig }: Pick<ModeratorProps, 'session' | 'onConfig'>) {
  const { mode, orderMode } = session.config
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-small font-semibold text-bone" id="seance-mode-label">
          {COPY.moderator.modeLabel}
        </span>
        <ToggleGroup type="single" value={mode} aria-labelledby="seance-mode-label" onValueChange={(v) => v && onConfig({ mode: v as SeanceMode })}>
          <ToggleGroupItem value="free" className="coarse:min-h-11">{COPY.moderator.modeFree}</ToggleGroupItem>
          <ToggleGroupItem value="roast" className="coarse:min-h-11">{COPY.moderator.modeRoast}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-small font-semibold text-bone" id="seance-order-label">
          {COPY.moderator.orderLabel}
        </span>
        <ToggleGroup type="single" value={orderMode} aria-labelledby="seance-order-label" onValueChange={(v) => v && onConfig({ orderMode: v as OrderMode })}>
          <ToggleGroupItem value="dynamic" className="coarse:min-h-11">{COPY.moderator.orderDynamic}</ToggleGroupItem>
          <ToggleGroupItem value="round-robin" className="coarse:min-h-11">{COPY.moderator.orderRound}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <p className="text-small text-dust">{COPY.moderator.rulesNote}</p>
    </div>
  )
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

export function TopicPopover({ session, onTopic }: Pick<ModeratorProps, 'session' | 'onTopic'>) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <StickerButton variant="secondary" size="sm" icon={<MessageSquareText />} sound={false} data-topic-trigger>
          {session.topic ? `${COPY.moderator.topic}: ${clip(session.topic, 26)}` : COPY.moderator.topicNone}
        </StickerButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,24rem)]">
        <TopicEditor session={session} onTopic={onTopic} onDone={() => setOpen(false)} idPrefix={id.replace(/:/g, '')} />
      </PopoverContent>
    </Popover>
  )
}

export function RulesPopover({ session, onConfig }: Pick<ModeratorProps, 'session' | 'onConfig'>) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <StickerButton variant="ghost" size="sm" icon={<Settings2 />} sound={false}>
          {COPY.moderator.rules}
        </StickerButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,22rem)]">
        <RulesEditor session={session} onConfig={onConfig} />
      </PopoverContent>
    </Popover>
  )
}

/* ───────────────────────── the desktop moderator panel ───────────────────────── */

export function ModeratorPanel(p: ModeratorProps & { empty?: ReactNode }) {
  return (
    <Panel annotation={COPY.candleAnnotation} padding="md" className="flex flex-col gap-4 !py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <TransportButtons session={p.session} roundOver={p.roundOver} onTransport={p.onTransport} onEnd={p.onEnd} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <TopicPopover session={p.session} onTopic={p.onTopic} />
          <RulesPopover session={p.session} onConfig={p.onConfig} />
        </div>
      </div>
      {p.empty ?? <InterjectForm session={p.session} onInterject={p.onInterject} />}
    </Panel>
  )
}
