/**
 * The talking half of Haunt: captions (always text), the anonymous-sharing choice, "ask about" chips from real
 * label facts, and the ask bar (typed or spoken). Layout follows the container: a bottom dock in a narrow
 * container (phone / phone-frame preview), a right-hand column at @4xl.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { BookOpen, ChevronRight, Keyboard, Mic, Send, Square } from 'lucide-react'
import type { Creature, Language, Product, ProductFact } from '@shared/schemas'
import { LANGUAGES } from '@shared/schemas'
import { receiptLines } from '@shared/receipts'
import { isPublicDemoProductId } from '@shared/whispers/publicDemo'
import { getPersonality } from '@shared/personalities'
import { Chip } from '@/components/ui/Chip'
import { IconButton } from '@/components/ui/IconButton'
import { Panel } from '@/components/ui/Panel'
import { PermissionState } from '@/components/ui/PermissionState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { createListener, isListenSupported, type Listener, type ListenState } from '@/engine/voice'
import { cn } from '@/lib/utils'
import { LANG_LABEL, MAX_QUESTION_CHARS, askChips, questionLogged, receiptSummary, type Consent } from './lib'
import type { AnswerMeta, Line, useAsk } from './useAsk'
import { lastAsked, type WhisperBack } from './useWhisperBack'
import { MemoryControls, WhisperGreeting } from './WhisperBack'

const MIC_COPY: Partial<Record<ListenState, string>> = {
  requesting: 'Waiting for the microphone…',
  listening: 'Listening. Speak your question.',
  processing: 'Turning speech into text…',
  'no-speech': 'Heard nothing. Try again or type.',
  network: 'Speech service unreachable. Type instead.',
  error: 'Speech input failed. Type instead.',
}

const WHISPER_COPY: Record<AnswerMeta['whisper'], string> = {
  shared: 'Shared anonymously with the brand.',
  local: 'Saved on this device only; the brand inbox is offline.',
  failed: 'This question could not be saved.',
  private: 'Not shared. You chose to ask privately.',
  test: 'Test mode: nothing here is logged.',
  pending: 'Sharing anonymously…',
}

/** Narrow containers keep this many of the newest lines expanded (2 question and answer pairs); older ones fold away. */
const NARROW_KEEP_LINES = 4

type Ask = ReturnType<typeof useAsk>

export interface TalkPanelProps {
  creature: Creature
  product: Product
  facts: ProductFact[]
  preview: boolean
  ask: Ask
  language: Language
  onLanguage: (l: Language) => void
  consent: Consent
  onConsent: (c: Exclude<Consent, 'unset'>) => void
  muted: boolean
  /** shown in place of the ask bar while the creature still sleeps */
  wakeActions?: ReactNode
  /** each change (after the first render) focuses the question input, when it is mounted, without scrolling */
  focusAskKey?: number
  /**
   * Wakes the creature. When given, the wide (@4xl) column shows the "Ask about" starter chips while the creature
   * sleeps; pressing one calls onWake and sends that question once the creature is awake (wakeActions gone).
   */
  onWake?: () => void
  /** Whisper Back (F51): the shopper's opt-in memory of the last question, owned by the page so the stage can show its controls too */
  wb: WhisperBack
}

export function TalkPanel({ creature, product, facts, preview, ask, language, onLanguage, consent, onConsent, muted, wakeActions, focusAskKey, onWake, wb }: TalkPanelProps) {
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [factsOpen, setFactsOpen] = useState(false)
  const [mic, setMic] = useState<ListenState>('idle')
  const [micGate, setMicGate] = useState<'closed' | 'rationale' | 'seen'>('closed')
  const [micNote, setMicNote] = useState<string | null>(null)
  const [interim, setInterim] = useState('')
  const [showEarlier, setShowEarlier] = useState(false)
  const listener = useRef<Listener | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const shareRef = useRef<HTMLButtonElement>(null)
  /** a starter question pressed while the creature slept: sent once it is awake */
  const wakeAsk = useRef<string | null>(null)
  const asleep = wakeActions !== undefined
  const wasAsleep = useRef(asleep)
  const lastFocusKey = useRef(focusAskKey)
  const busy = ask.phase === 'thinking'
  const listening = mic === 'requesting' || mic === 'listening' || mic === 'processing'
  const focusInput = () => inputRef.current?.focus({ preventScroll: true })
  const send = (q: string, share: boolean) => {
    wb.remember(q)
    void ask.ask(q, share)
  }

  useEffect(() => () => listener.current?.dispose(), [])
  // keep the START of the newest answer in view (a long answer must be read from its first word), with the question
  // that asked for it just above, so the pair reads together; a tall question gives way to the answer
  useEffect(() => {
    const el = logRef.current
    const last = el?.lastElementChild as HTMLElement | null
    if (!el || !last) return
    if (ask.lines.length === 0) {
      el.scrollTop = 0 // the greeting (or the intro line) is read from its first word
      return
    }
    if (ask.lines.at(-1)?.who !== 'creature') {
      el.scrollTop = el.scrollHeight
      return
    }
    const q = ask.lines.at(-2)?.who === 'shopper' ? (last.previousElementSibling as HTMLElement | null) : null
    // as much of the question as fits while the whole answer (and its fact receipt) shows; never past the answer's first word
    const fitWhole = last.offsetTop + last.offsetHeight - el.clientHeight + 4
    el.scrollTop = Math.min(last.offsetTop - 4, Math.max((q ?? last).offsetTop - 4, fitWhole))
  }, [ask.lines])

  const submit = (text: string) => {
    const q = text.trim()
    if (!q || busy) return
    if (!preview && consent === 'unset') {
      setPending(q) // ask the sharing question first; the shopper's words stay in the box
      return
    }
    setDraft('')
    send(q, !preview && consent === 'share')
    focusInput()
  }

  // the parent asks for the input (after waking, stopping the camera, returning to the page)
  useEffect(() => {
    if (focusAskKey === lastFocusKey.current) return
    lastFocusKey.current = focusAskKey
    focusInput()
  }, [focusAskKey])
  // the creature woke: a starter question pressed while asleep goes out now. Focus is the parent's call (focusAskKey),
  // because leaving the shelf for the camera dialog also unmounts the wake actions and must keep focus in that dialog.
  useEffect(() => {
    const woke = wasAsleep.current && !asleep
    wasAsleep.current = asleep
    if (!woke) return
    const q = wakeAsk.current
    wakeAsk.current = null
    if (q) submit(q)
    // submit is recreated every render; this runs only on the asleep -> awake edge
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asleep])
  // the sharing question takes focus so a keyboard or screen-reader user meets it at once
  useEffect(() => {
    if (pending) shareRef.current?.focus({ preventScroll: true })
  }, [pending])

  const choose = (c: Exclude<Consent, 'unset'>) => {
    onConsent(c)
    const q = pending
    setPending(null)
    setDraft('')
    if (q) send(q, c === 'share')
    focusInput()
  }
  const cancelPending = () => {
    setPending(null) // the draft stays in the box
    focusInput()
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    submit(draft)
  }
  const askWhileAsleep = (q: string) => {
    wakeAsk.current = q
    onWake?.()
  }

  const startListening = () => {
    listener.current?.dispose()
    setInterim('')
    setMicNote(null)
    const l = createListener({
      language,
      onState: setMic,
      onInterim: setInterim,
      onFinal: (text) => {
        // never auto-sent: the shopper confirms what was heard
        setDraft(text.slice(0, MAX_QUESTION_CHARS))
        setInterim('')
        inputRef.current?.focus()
      },
    })
    listener.current = l
    l.start()
  }
  const onMic = () => {
    if (listening) return listener.current?.stop()
    if (!isListenSupported()) return setMicNote('Speech input is not supported in this browser. Type instead.')
    if (micGate !== 'seen') return setMicGate('rationale')
    startListening()
  }

  const lastAnswer = [...ask.lines].reverse().find((l) => l.who === 'creature')
  const justAsked = lastAsked(ask.lines)
  const chips = askChips(facts)
  const micBlocked = mic === 'denied' ? 'denied' : mic === 'no-mic' ? 'unavailable' : null
  const sendReason = busy ? 'Reading the label…' : !draft.trim() ? 'Type or speak a question first' : undefined
  const typeInstead = () => {
    setMicGate('closed')
    setMic('idle')
    inputRef.current?.focus()
  }
  const folded = showEarlier ? 0 : Math.max(0, ask.lines.length - NARROW_KEEP_LINES)

  let notice: ReactNode = null
  if (pending) {
    notice = (
      <Panel
        variant="specimen"
        padding="sm"
        className="space-y-2"
        role="alertdialog"
        aria-labelledby="haunt-consent-title"
        aria-describedby="haunt-consent-body"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          cancelPending()
        }}
      >
        <p id="haunt-consent-title" className="font-sans text-small font-bold">
          Help the brand fix its label?
        </p>
        <p id="haunt-consent-body" className="text-small leading-snug">
          {isPublicDemoProductId(product.id)
            ? 'This is a demo product: if you share, your question text, its language and the time appear on the public demo wall, where anyone can watch questions arrive. Never your name, an account, a voice recording or a device id.'
            : 'If you share, the brand sees your question text, its language and the time. Never your name, an account, a voice recording or a device id.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <StickerButton ref={shareRef} size="sm" variant="secondary" className="min-h-11 focus-visible:outline-ink" onClick={() => choose('share')}>
            Ask and share anonymously
          </StickerButton>
          <StickerButton
            size="sm"
            variant="ghost"
            className="min-h-11 [--sb-edge:var(--color-ink)] [--sb-text:var(--color-void)] focus-visible:outline-ink"
            onClick={() => choose('private')}
          >
            Ask without sharing
          </StickerButton>
        </div>
      </Panel>
    )
  } else if (micBlocked) {
    notice = (
      <PermissionState
        device="microphone"
        status={micBlocked}
        onRequest={micBlocked === 'denied' ? startListening : undefined}
        fallback={{ label: 'Type instead', onClick: typeInstead, icon: <Keyboard size={16} strokeWidth={1.75} /> }}
        className="max-h-[52dvh] overflow-auto"
      />
    )
  } else if (micGate === 'rationale') {
    notice = (
      <PermissionState
        device="microphone"
        status="prompt"
        reason={`${creature.name} only hears you while the mic button is on. Your browser turns speech into text, and in Chrome or Edge the audio goes to the browser maker's speech service. Nothing is recorded or kept here.`}
        onRequest={() => {
          setMicGate('seen')
          startListening()
        }}
        fallback={{ label: 'Type instead', onClick: typeInstead, icon: <Keyboard size={16} strokeWidth={1.75} /> }}
        className="max-h-[52dvh] overflow-auto"
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-col gap-3 @4xl:flex-1">
      {/* wide container: the label as a paper specimen next to the conversation */}
      <div className="hidden @4xl:block">
        {ask.lines.length > 0 ? (
          // once the talk starts the answers (and their receipts) need the room: the label folds to one line
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control border border-slab bg-void/40 px-3 font-mono text-label uppercase tracking-label text-ash hover:text-bone [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden size={14} strokeWidth={1.75} className="shrink-0 transition-transform group-open:rotate-90 motion-off:transition-none" />
              <span className="min-w-0 truncate">
                Label facts ({facts.length}) <span className="normal-case tracking-normal text-dust">{product.name}</span>
              </span>
            </summary>
            <div className="mt-2 max-h-[30dvh] overflow-y-auto overscroll-contain">
              <LabelFacts creature={creature} product={product} facts={facts} />
            </div>
          </details>
        ) : (
          <LabelFacts creature={creature} product={product} facts={facts} />
        )}
      </div>

      {/* Whisper Back: a returning shopper (opted in) is greeted with their last question for this product. Outside the log so a
          short dock or the asleep column never squeezes it; "Ask it again" wakes a sleeping creature. */}
      {ask.lines.length === 0 && !notice && (
        <WhisperGreeting
          wb={wb}
          name={creature.name}
          onAsk={(q) => {
            setDraft(q) // if the sharing question comes first, the words wait in the box
            if (asleep) askWhileAsleep(q)
            else submit(q)
          }}
        />
      )}

      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label={`Conversation with ${creature.name}`}
        tabIndex={0} // a scrollable region must be keyboard-focusable (axe scrollable-region-focusable)
        className={cn(
          'relative max-h-[40dvh] min-h-0 space-y-2.5 overflow-y-auto overscroll-contain pr-1 @4xl:block @4xl:max-h-none',
          ask.lines.length > 0 && '@4xl:min-h-56', // a floor: the answer and its receipt never collapse to nothing
          !wakeActions && '@4xl:flex-1', // asleep: the starters sit right under the label, no dead gap
          notice && 'hidden', // a narrow dock shows the question being asked about, not the history
        )}
      >
        {ask.lines.length === 0 ? (
          <>
            {/* wide column: the creature's own catchphrase, in its voice, before the first question (real card data) */}
            {creature.catchphrase && !wb.last && (
              <blockquote className="hidden border-l-2 border-violet/60 py-1 pl-4 @4xl:my-4 @4xl:block">
                <p className="max-w-[34ch] font-display text-heading leading-snug text-bone/85">“{creature.catchphrase}”</p>
                <footer className="mt-2 font-mono text-label uppercase tracking-label text-dust">{creature.name}</footer>
              </blockquote>
            )}
            {!wb.last && (
              <p className="text-small text-ash">
                {facts.length > 0
                  ? `Ask ${creature.name} about this product. Answers come only from its label.`
                  : 'This label has no facts yet. Ask anyway, I will say what I do not know.'}
              </p>
            )}
            {/* narrow dock: the opt-in is met before the first question, where the empty log leaves room for it (the wide page keeps it on the stage) */}
            {!wb.last && <MemoryControls wb={wb} justAsked={justAsked} className="@4xl:hidden" />}
          </>
        ) : (
          <>
            {folded > 0 && (
              // narrow containers only: older lines fold so the creature keeps its stage; the wide column shows all
              <StickerButton size="sm" variant="ghost" className="coarse:min-h-11 @4xl:hidden" onClick={() => setShowEarlier(true)}>
                Show {folded} earlier {folded === 1 ? 'line' : 'lines'}
              </StickerButton>
            )}
            {ask.lines.map((l, i) => (
              <div key={l.id} className={cn(i < folded && 'hidden @4xl:block')}>
                <Caption line={l} name={creature.name} latest={l === lastAnswer} />
              </div>
            ))}
          </>
        )}
      </div>

      {busy && (
        <div className="flex items-center justify-between gap-3">
          <RitualLoader size="sm" layout="inline" label="Reading the label…" />
          <StickerButton size="sm" variant="ghost" onClick={ask.cancel}>
            Cancel
          </StickerButton>
        </div>
      )}

      {notice}

      {asleep ? (
        // wide column, asleep: the starters and the wake CTA sit at the foot, level with the shelf (no dead band below)
        <div className="flex flex-col gap-3 @4xl:mt-auto">
          {onWake && chips.length > 0 && (
            <div className="hidden space-y-2 @4xl:block">
              <p id={`haunt-starters-${creature.id}`} className="font-mono text-label uppercase tracking-label text-ash">
                Ask about
              </p>
              <div role="group" aria-labelledby={`haunt-starters-${creature.id}`} className="flex flex-wrap gap-2">
                {chips.map((c) => (
                  <Chip key={c.label} onClick={() => askWhileAsleep(c.question)} className="coarse:h-11">
                    {c.label}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          {wakeActions}
        </div>
      ) : (
        <>
          {!notice && chips.length > 0 && (
            <div role="group" aria-label="Ask about" className="-mx-1 flex shrink-0 gap-2 overflow-x-auto px-1 pb-1 [mask-image:linear-gradient(to_right,black_82%,transparent)] [scrollbar-width:none] @4xl:flex-wrap @4xl:[mask-image:none]">
              {chips.map((c) => (
                <Chip key={c.label} onClick={() => submit(c.question)} disabled={busy} className="shrink-0 coarse:h-11">
                  {c.label}
                </Chip>
              ))}
            </div>
          )}

          <form onSubmit={onSubmit} className="flex shrink-0 items-center gap-2" aria-label={`Ask ${creature.name}`}>
            <label htmlFor={`haunt-q-${creature.id}`} className="sr-only">
              Your question for {creature.name}
            </label>
            <Input
              ref={inputRef}
              id={`haunt-q-${creature.id}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && listening) listener.current?.abort()
              }}
              maxLength={MAX_QUESTION_CHARS}
              placeholder="Type a question"
              autoComplete="off"
              enterKeyHint="send"
              className="h-12 flex-1"
            />
            <IconButton
              label={listening ? 'Stop listening' : 'Speak your question'}
              icon={listening ? <Square strokeWidth={1.75} /> : <Mic strokeWidth={1.75} />}
              pressed={listening}
              variant={listening ? 'danger' : 'secondary'}
              onClick={onMic}
              tooltipSide="top"
            />
            <StickerButton
              type="submit"
              variant={preview ? 'secondary' : 'primary'}
              icon={<Send strokeWidth={1.75} />}
              disabled={Boolean(sendReason)}
              disabledReason={sendReason}
              className="h-12"
            >
              Ask
            </StickerButton>
          </form>
          {(interim || MIC_COPY[mic] || micNote) && (
            <p role="status" className="flex items-center gap-2 text-small text-ash">
              {listening && <span aria-hidden className="size-2 animate-pulse rounded-pill bg-blood motion-off:animate-none" />}
              {interim ? <span className="text-bone">“{interim}”</span> : (micNote ?? MIC_COPY[mic])}
            </p>
          )}
        </>
      )}

      {/* the newest answer's disclosure lives outside the scrolling log so it is never clipped */}
      <div aria-live="polite">{lastAnswer?.who === 'creature' && lastAnswer.meta && <Disclosure meta={lastAnswer.meta} ask={ask} muted={muted} />}</div>

      {/* SheetTrigger: Radix returns focus to the Label facts button when the sheet closes */}
      <Sheet open={factsOpen} onOpenChange={setFactsOpen}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ToggleGroup
            type="single"
            value={language}
            onValueChange={(v) => v && onLanguage(v as Language)}
            aria-label="Answer language"
            disabled={ask.phase !== 'idle'}
          >
            {LANGUAGES.map((l) => (
              <ToggleGroupItem key={l} value={l} aria-label={l === 'en' ? 'English' : l === 'hi' ? 'Hindi' : 'Hinglish'} className="min-h-11 min-w-11">
                {LANG_LABEL[l]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <SheetTrigger asChild>
            <StickerButton size="sm" variant="ghost" icon={<BookOpen strokeWidth={1.75} />} className="min-h-11 @4xl:hidden">
              Label facts
            </StickerButton>
          </SheetTrigger>
          {!preview && consent !== 'unset' && <ShareSwitch consent={consent} onConsent={onConsent} className="ml-auto hidden @4xl:flex" />}
          {preview && <span className="ml-auto font-mono text-micro uppercase tracking-label text-dust">Test mode: nothing is logged</span>}
        </div>
        <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>What the label says</SheetTitle>
            <SheetDescription>{creature.name} answers only from these facts.</SheetDescription>
          </SheetHeader>
          <div className="px-5 pb-6">
            <LabelFacts creature={creature} product={product} facts={facts} bare />
            {!preview && consent !== 'unset' && <ShareSwitch consent={consent} onConsent={onConsent} className="mt-5 border-t border-slab pt-4" />}
            <MemoryControls wb={wb} justAsked={justAsked} className="mt-5 border-t border-slab pt-4" />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function ShareSwitch({ consent, onConsent, className }: { consent: Consent; onConsent: (c: Exclude<Consent, 'unset'>) => void; className?: string }) {
  return (
    <label className={cn('flex min-h-11 items-center gap-2 text-small text-ash', className)}>
      <Switch checked={consent === 'share'} onCheckedChange={(on) => onConsent(on ? 'share' : 'private')} aria-label="Share my questions anonymously" />
      Share my questions anonymously
    </label>
  )
}

function Caption({ line, name, latest }: { line: Line; name: string; latest: boolean }) {
  if (line.who === 'shopper') {
    return (
      <p className={cn('ml-auto w-fit max-w-[85%] rounded-sticker border border-slab bg-tomb px-3 py-2 text-small text-bone', line.cancelled && 'opacity-60')}>
        <span className="sr-only">You asked: </span>
        {line.text}
        {line.cancelled && <span className="ml-2 font-mono text-micro uppercase text-dust">cancelled</span>}
      </p>
    )
  }
  const m = line.meta
  return (
    <div data-spirit-mode={m?.mode} className="space-y-1.5">
      <p className="font-mono text-micro uppercase tracking-label text-ecto">{name}</p>
      <p className={cn('max-w-[62ch] text-body text-bone', latest && '@4xl:text-lead @4xl:leading-snug')}>{line.text}</p>
      {m && latest && (
        // the newest receipt opens in the wide column; a narrow dock folds it like the older ones, so it is never cut off mid-card
        <>
          <div className="hidden @4xl:block">
            <FactReceipt receipt={m.receipt} logged={questionLogged(m.whisper)} open />
          </div>
          <div className="@4xl:hidden">
            <FactReceipt receipt={m.receipt} logged={questionLogged(m.whisper)} open={false} />
          </div>
        </>
      )}
      {m && !latest && <FactReceipt receipt={m.receipt} logged={questionLogged(m.whisper)} open={false} />}
    </div>
  )
}

/**
 * Where the newest answer came from and what happened to the question: offline fallback, whisper outcome, voice.
 * Rendered outside the scrolling log so it can never be clipped. The whisper line is always shown (except in test
 * mode), apart from 'shared' when the receipt above already says "logged anonymously". A 'local' whisper never
 * claims a log: it says the question stayed on this device.
 */
function Disclosure({ meta: m, ask, muted }: { meta: AnswerMeta; ask: Ask; muted: boolean }) {
  const receiptSaysLogged = questionLogged(m.whisper) && !m.receipt.covered
  const whisper = m.whisper === 'test' || receiptSaysLogged ? null : m.whisper === 'local' && !m.receipt.covered ? `Not on my label. ${WHISPER_COPY.local}` : WHISPER_COPY[m.whisper]
  const offline = m.mode === 'offline' ? 'Answered from the label by a local fallback, not by AI.' : null
  return (
    <div className="space-y-1.5" data-disclosure>
      <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
        <VoiceChip ask={ask} muted={muted} />
      </div>
      {ask.voiceProblem && <p className="text-small text-candy">{ask.voiceProblem}</p>}
      {(offline || whisper) && (
        <p className="text-small leading-snug text-ash">
          {offline}
          {offline && whisper && ' '}
          {whisper}
        </p>
      )}
    </div>
  )
}

/**
 * Fact Receipt (feature 93): the label lines the answer actually cited, each with its provenance in words, whether
 * the brand-safety filter rewrote it, and where the answer came from (always the last line, so an offline answer
 * never reads as live AI). Plain text, so it is reachable by keyboard and screen reader; older answers fold it
 * into a <details> so the log stays short. It renders with its line, so nothing above it moves.
 */
function FactReceipt({ receipt, logged, open }: { receipt: AnswerMeta['receipt']; logged: boolean; open: boolean }) {
  const lines = receiptLines(receipt, { questionLogged: logged })
  const factCount = receipt.facts.length
  const body = (
    <ul className="divide-y divide-dashed divide-ink/25">
      {receipt.facts.map((f) => (
        <li key={f.index} className="flex items-baseline justify-between gap-3 py-1 first:pt-0">
          <span className="min-w-0 normal-case">
            <span className="font-bold uppercase">{f.key}</span> {f.value}
          </span>
          <span className={cn('shrink-0', f.provenance === 'verified' ? 'text-void' : 'rounded-stamp bg-candy/30 px-1 text-void')}>
            {f.provenance === 'verified' ? 'Verified' : 'Not verified'}
          </span>
        </li>
      ))}
      {lines.slice(factCount).map((l, i, rest) => (
        <li key={l} className={cn('py-1 last:pb-0', i === rest.length - 1 ? 'font-bold' : '', i === 0 && factCount === 0 && 'pt-0')}>
          {l}
        </li>
      ))}
    </ul>
  )
  const cls = 'max-w-[62ch] font-mono text-micro uppercase leading-snug tracking-label text-void'
  if (open) {
    return (
      <Panel variant="specimen" padding="none" className={cn(cls, 'px-3 py-2', !receipt.covered && 'pr-28')} role="group" aria-label="Label receipt for this answer" data-receipt={receipt.covered ? 'covered' : 'none'}>
        {body}
        {!receipt.covered && (
          // the receipt's own rubber stamp: the text line above already says it, so the stamp is decoration
          <Stamp tone="candy" rotate={-4} className="absolute top-1/2 right-2 -translate-y-1/2" aria-hidden>
            Off label
          </Stamp>
        )}
      </Panel>
    )
  }
  return (
    <details className="group max-w-[62ch]" data-receipt={receipt.covered ? 'covered' : 'none'}>
      <summary className="inline-flex min-h-8 coarse:min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-stamp font-mono text-micro uppercase tracking-label text-ash hover:text-bone [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden size={14} strokeWidth={1.75} className="shrink-0 transition-transform group-open:rotate-90 motion-off:transition-none" />
        Receipt: {receiptSummary(receipt)}
      </summary>
      <Panel variant="specimen" padding="none" className={cn(cls, 'mt-1 px-3 py-2')}>
        {body}
      </Panel>
    </details>
  )
}

function VoiceChip({ ask, muted }: { ask: Ask; muted: boolean }) {
  if (ask.phase === 'voicing') return <span className="font-mono text-micro uppercase tracking-label text-ash">Preparing voice…</span>
  if (muted) return <Chip size="sm">Muted. Captions only.</Chip>
  if (!ask.voice || ask.voice.engineId === 'silent') return null
  const synced = ask.voice.syncQuality === 'audio-aligned' || ask.voice.syncQuality === 'boundary-anchored'
  return (
    <Chip size="sm" tone={synced ? 'ecto' : 'neutral'} title={ask.voice.note}>
      {synced ? 'Lip-sync' : 'Text-paced (estimated)'}
    </Chip>
  )
}

/** Text equivalent of the creature: who it is and every fact it may use, each marked verified or not. */
export function LabelFacts({ creature, product, facts, bare }: { creature: Creature; product: Product; facts: ProductFact[]; bare?: boolean }) {
  const personality = getPersonality(creature.personalityCardId)
  const body = (
    <>
      <p className={cn('font-display text-heading leading-tight', bare ? 'text-bone' : 'text-void')}>{product.name}</p>
      <p className={cn('mt-1 text-small', bare ? 'text-ash' : 'text-void/75')}>
        {creature.name}, the {personality.name} spirit{creature.catchphrase ? `: “${creature.catchphrase}”` : ''}
      </p>
      {facts.length === 0 ? (
        <p className={cn('mt-3 text-small', bare ? 'text-ash' : 'text-void/75')}>No facts on this label yet.</p>
      ) : (
        <dl className="mt-3 space-y-2">
          {facts.map((f) => (
            <div key={f.key} className={cn('grid grid-cols-[minmax(0,7rem)_1fr] gap-x-3 border-t pt-2', bare ? 'border-slab' : 'border-ink/20')}>
              <dt className={cn('font-mono text-micro uppercase tracking-label', bare ? 'text-ash' : 'text-void/70')}>{f.key}</dt>
              <dd className={cn('text-small', bare ? 'text-bone' : 'text-void')}>
                {f.value}{' '}
                <span className={cn('font-mono text-micro uppercase', f.verified ? (bare ? 'text-ecto' : 'text-void/60') : 'text-candy')}>
                  {f.verified ? 'verified' : 'unverified'}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
  if (bare) return <div>{body}</div>
  return (
    <Panel variant="specimen" padding="sm" tape="tl">
      {body}
    </Panel>
  )
}
