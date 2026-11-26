/**
 * Talk strip: the conversation log (session memory only, never stored) and the composer (text always works;
 * the mic is a one-shot helper whose transcript lands in the field for review and is never auto-sent).
 */
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Keyboard, Mic, Send, Square } from 'lucide-react'
import type { Language } from '@shared/schemas'
import { Chip } from '@/components/ui/Chip'
import { Input } from '@/components/ui/input'
import { PermissionState } from '@/components/ui/PermissionState'
import { StickerButton } from '@/components/ui/StickerButton'
import { WithTooltip } from '@/components/ui/tooltip'
import { useSpiritStatus } from '@/services/spirit'
import { cn } from '@/lib/utils'
import { useListen } from './hooks'
import { MAX_MESSAGE, fallbackCopy, type Turn } from './logic'

const MODE = {
  live: { label: 'Live', tone: 'ecto' },
  cache: { label: 'Cached', tone: 'violet' },
  offline: { label: 'Offline spirit', tone: 'candy' },
} as const

/** liveId: the reply currently shown as the big caption; it stays in the log for screen readers but is drawn once. */
export function TranscriptLog({
  turns,
  thinking,
  creatureName,
  liveId = null,
  className,
}: {
  turns: Turn[]
  thinking: boolean
  creatureName: string
  liveId?: number | null
  className?: string
}) {
  const box = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns.length, thinking])
  return (
    <ol ref={box} role="log" aria-label="Conversation" aria-live="polite" className={cn('relative flex flex-col gap-2.5 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]', turns.length > 0 && 'pt-4 [mask-image:linear-gradient(to_bottom,transparent,black_16px)]', className)}>
      {turns.map((t) =>
        t.role === 'notice' ? (
          <li key={t.id} className="self-center rounded-pill border border-slab px-3 py-1 font-mono text-micro uppercase tracking-label text-ash">
            {t.text}
          </li>
        ) : t.role === 'user' ? (
          <li key={t.id} className="max-w-[85%] self-end rounded-sticker rounded-br-[4px] bg-tomb px-3.5 py-2 text-small text-bone" lang={t.language === 'hi' ? 'hi' : undefined}>
            <span className="sr-only">You: </span>
            {t.text}
          </li>
        ) : (
          <li key={t.id} className={cn('flex max-w-[92%] flex-col gap-1 self-start', t.id === liveId && 'sr-only')}>
            <span className="flex flex-wrap items-center gap-2 font-mono text-micro uppercase tracking-label text-dust">
              <span className="text-bone">{creatureName}</span>
              {t.interrupt && <span className="text-blood">interrupts</span>}
              {t.mode && (
                <Chip size="sm" tone={MODE[t.mode].tone} data-spirit-mode={t.mode}>
                  {MODE[t.mode].label}
                </Chip>
              )}
              {t.mode === 'offline' && (
                <WithTooltip label={t.fallbackReason ? `Reason code: ${t.fallbackReason}` : 'No reason given'}>
                  <span tabIndex={0} className="cursor-help rounded-stamp underline decoration-dotted underline-offset-2" data-fallback-reason={t.fallbackReason}>
                    {fallbackCopy(t.fallbackReason)}
                  </span>
                </WithTooltip>
              )}
              {t.guardrail && <span className="text-candy">Adjusted for unsupported claims</span>}
            </span>
            <span className="rounded-sticker rounded-tl-[4px] border border-slab bg-crypt px-3.5 py-2 text-small text-bone" lang={t.language === 'hi' ? 'hi' : undefined}>
              {t.text}
            </span>
          </li>
        ),
      )}
      {thinking && (
        <li className="self-start font-mono text-label uppercase tracking-label text-violet" aria-label={`${creatureName} is thinking`}>
          Thinking…
        </li>
      )}
    </ol>
  )
}

/** Where the reply that is being spoken came from, shown beside the live caption (the log row is hidden meanwhile). */
export function ReplyMode({ turn, className }: { turn: Turn | undefined; className?: string }) {
  if (!turn || turn.role !== 'creature' || !turn.mode) return null
  return (
    <span className={cn('flex shrink-0 items-center gap-2 font-mono text-micro uppercase tracking-label text-dust', className)}>
      <Chip size="sm" tone={MODE[turn.mode].tone} data-spirit-mode={turn.mode}>
        {MODE[turn.mode].label}
      </Chip>
      {turn.mode === 'offline' && <span title={turn.fallbackReason ? `Reason code: ${turn.fallbackReason}` : undefined}>{fallbackCopy(turn.fallbackReason)}</span>}
      {turn.guardrail && <span className="text-candy">Adjusted for unsupported claims</span>}
    </span>
  )
}

/** Router health in words. Before the first reply nothing is claimed. compact = one line (mobile Talk tab). */
export function SpiritLine({ compact = false }: { compact?: boolean }) {
  const s = useSpiritStatus()
  if (s.lastMode === 'offline' || s.routerReachable === false)
    return (
      <p className={cn('flex items-center gap-2 text-small text-candy', compact && 'min-w-0 shrink-0')}>
        <Chip size="sm" tone="candy">
          Offline spirit
        </Chip>
        <span className={cn(compact && 'truncate')}>{compact ? 'Router asleep. Offline answers.' : 'The router is asleep. The offline spirit is answering.'}</span>
      </p>
    )
  if (s.lastMode === 'live' || s.lastMode === 'cache')
    return (
      <p className={cn('flex items-center gap-2 text-small text-ash', compact && 'min-w-0 shrink-0')}>
        <Chip size="sm" tone="ecto">
          Live spirit
        </Chip>
        <span className={cn(compact && 'truncate')}>Replies come from the Spirit Router.</span>
      </p>
    )
  return null
}

const LISTEN_COPY: Partial<Record<string, string>> = {
  requesting: 'Waiting for the microphone…',
  listening: 'Listening. Speak now',
  processing: 'Transcribing…',
  'no-speech': 'Nothing heard. Try again, or type.',
  network: 'The browser speech service is unreachable. Type instead.',
  error: 'Speech input failed. Type instead.',
}

export function Composer({
  language,
  thinking,
  error,
  onSend,
  inputRef,
  compact = false,
  privacyNote = true,
  onTyping,
  className,
}: {
  language: Language
  thinking: boolean
  error: string | null
  onSend: (text: string) => Promise<boolean>
  inputRef: RefObject<HTMLInputElement | null>
  /** sticky mobile bar: no counter row until there is something to say, privacy note lives in the Talk tab */
  compact?: boolean
  /** compact only: false when the page shows the speech disclosure elsewhere (mobile Talk tab) */
  privacyNote?: boolean
  /** true while the field holds a message: the page hands the one primary action over to Send */
  onTyping?: (typing: boolean) => void
  className?: string
}) {
  const [text, setText] = useState('')
  const typing = text.trim().length > 0
  useEffect(() => onTyping?.(typing), [typing, onTyping])
  const [heard, setHeard] = useState(false)
  const mic = useListen(language, (t) => {
    setText(t.slice(0, MAX_MESSAGE))
    setHeard(true)
    inputRef.current?.focus()
  })
  const empty = !text.trim()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (empty || thinking) return
    const msg = text
    setText('')
    setHeard(false)
    await onSend(msg)
  }
  const shown = mic.active && mic.interim ? mic.interim : text
  const status = mic.active ? LISTEN_COPY[mic.state] : heard ? 'Heard you. Check it, then send.' : LISTEN_COPY[mic.state]

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <form onSubmit={submit} className="flex items-center gap-2">
        <label htmlFor="possess-message" className="sr-only">
          Message
        </label>
        <Input
          ref={inputRef}
          id="possess-message"
          value={shown}
          maxLength={MAX_MESSAGE}
          readOnly={mic.active}
          placeholder={language === 'hi' ? 'कुछ भी पूछिए…' : compact ? 'Ask it anything…' : 'Ask it anything. It answers in character.'}
          lang={language === 'hi' ? 'hi' : undefined}
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value)
            setHeard(false)
          }}
          className="min-w-0 flex-1"
        />
        {!mic.blocked && (
          <StickerButton
            type="button"
            size="md"
            variant={mic.active ? 'danger' : 'ghost'}
            icon={mic.active ? <Square size={16} strokeWidth={2} /> : <Mic size={18} strokeWidth={1.75} />}
            onClick={mic.active ? mic.stop : mic.start}
            aria-label={mic.active ? 'Stop listening' : 'Speak your message'}
            className={cn('max-sm:w-11 max-sm:px-0', mic.state === 'listening' && 'motion-safe:animate-pulse')}
          >
            <span className="max-sm:sr-only">{mic.active ? 'Stop' : 'Speak'}</span>
          </StickerButton>
        )}
        <StickerButton
          type="submit"
          variant="primary"
          size="md"
          icon={<Send size={18} strokeWidth={1.75} />}
          loading={thinking}
          loadingLabel="Thinking…"
          disabled={empty}
          disabledReason="Type a message first"
          sound
        >
          Send
        </StickerButton>
      </form>
      {/* always mounted, so a status that appears is announced even when the visual row was hidden */}
      <p aria-live="polite" className="sr-only">
        {status ?? ''}
      </p>
      {(!compact || status || text.length > 0 || (privacyNote && !mic.blocked)) && (
        <div className="flex items-start justify-between gap-x-4">
          {/* compact bars carry the speech disclosure in the status slot until there is a status to say */}
          {compact && !status && privacyNote && !mic.blocked ? (
            <SpeechPrivacyNote className="min-w-0 text-micro leading-snug" />
          ) : (
            <p aria-hidden className="min-w-0 text-small text-ash">
              {status ?? ''}
            </p>
          )}
          <span className="shrink-0 font-mono text-micro text-dust tabular-nums">
            {text.length}/{MAX_MESSAGE}
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="text-small text-candy">
          {error}
        </p>
      )}
      {mic.blocked && mic.state === 'idle' && mic.blocked !== 'denied' && (
        <p className="flex items-center gap-2 text-small text-ash">
          <Keyboard className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          {mic.blocked === 'insecure' ? 'Voice input needs a secure (https) page. Type instead.' : 'Voice input is not available in this browser. Type instead.'}
        </p>
      )}
      {mic.blocked && (mic.state !== 'idle' || mic.blocked === 'denied') && (
        <PermissionState
          device="microphone"
          status={mic.blocked}
          onRequest={mic.blocked === 'denied' ? mic.retry : undefined}
          fallback={{ label: 'Type instead', onClick: () => inputRef.current?.focus(), icon: <Keyboard size={16} strokeWidth={1.75} /> }}
        />
      )}
      {!mic.blocked && !compact && <SpeechPrivacyNote />}
    </div>
  )
}

/** Disclosure for the browser speech service (shown in the Talk tab when the composer is a compact sticky bar). */
export function SpeechPrivacyNote({ className }: { className?: string }) {
  return <p className={cn('text-small text-dust', className)}>Speech input uses your browser. In Chrome and Edge the audio goes to the browser vendor to be transcribed.</p>
}

const STARTERS: Record<Language, string[]> = {
  en: ['Who are you?', 'What is this for?', 'Tell me a joke', 'How are you?'],
  hinglish: ['Tum kaun ho?', 'Kis kaam aate ho?', 'Ek joke sunao', 'Kaise ho?'],
  hi: ['आप कौन हैं?', 'आप किस काम आते हैं?', 'कोई चुटकुला सुनाइए', 'आप कैसे हैं?'],
}

/** Empty conversation: real first questions that send on tap (so the strip is never a blank box). */
export function ConversationStarters({
  language,
  creatureName,
  onAsk,
  disabled,
  row = false,
  lead = false,
  className,
}: {
  language: Language
  creatureName: string
  onAsk: (text: string) => void
  disabled: boolean
  /** the first question is the screen's one primary action until the visitor types their own */
  lead?: boolean
  /** one line that scrolls sideways (desktop centre column, where height is the scarce thing) */
  row?: boolean
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <p className={cn('text-small text-ash', row && 'sr-only')}>{creatureName} is awake and listening. Ask it something, or start with one of these.</p>
      {!disabled && (
      <div role="group" aria-label="Conversation starters" className={cn('flex gap-2', row ? 'overflow-x-auto pb-1 [scrollbar-width:none]' : 'flex-wrap')}>
        {STARTERS[language].map((q, i) =>
          lead && i === 0 ? (
            <StickerButton key={q} size="md" variant="primary" onClick={() => onAsk(q)} className="shrink-0" lang={language === 'hi' ? 'hi' : undefined}>
              {q}
            </StickerButton>
          ) : (
            <Chip key={q} size="md" variant="outline" tone="bone" onClick={() => onAsk(q)} className="min-h-11 shrink-0" lang={language === 'hi' ? 'hi' : undefined}>
              {q}
            </Chip>
          ),
        )}
      </div>
      )}
    </div>
  )
}
