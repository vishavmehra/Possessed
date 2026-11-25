import { memo, useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react'
import { Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { StickerButton } from '@/components/ui/StickerButton'
import { useReducedMotion } from '@/state/session'
import {
  BOARD,
  BOARD_VIEWBOX,
  DIGITS,
  REST,
  ROW_ONE,
  ROW_TWO,
  targetForSubmit,
  targetsForInput,
} from '@/engine/interactions/ouija'
import { createPlanchette, type Planchette, type PlanchetteState } from '@/engine/interactions/planchette'

/**
 * Ouija Prompt - a real, accessible <textarea> with a decorative planchette. CLAUDE.md §4.9, docs/06 §10.5.
 *
 * The text field is the only interactive control that matters: it is a labelled, controlled textarea with
 * maxLength and a real <form>, so typing, paste, IME, autofill, undo and screen readers all behave natively.
 * The board is aria-hidden decoration. It never delays typing: the planchette only FOLLOWS `value` from an
 * effect, and drops old hops if you type faster than it can glide. Reduced motion: it jumps instead of gliding.
 *
 *   <OuijaPrompt value={brief} onChange={setBrief} onSubmit={(text) => makeReel(text)} />
 */
export interface OuijaPromptProps {
  value: string
  onChange: (value: string) => void
  /** Fired by the submit button and Ctrl/Cmd+Enter, only with non-empty text. */
  onSubmit?: (value: string) => void
  label?: string
  hint?: string
  placeholder?: string
  maxLength?: number
  name?: string
  submitLabel?: string
  disabled?: boolean
  /** Force the planchette to jump instead of glide. */
  staticBoard?: boolean
  className?: string
}

const { width: W, height: H } = BOARD_VIEWBOX
const BODY = 'M0,-17 C9,-13 15,-4 15,5 C15,14 8,19 0,19 C-8,19 -15,14 -15,5 C-15,-4 -9,-13 0,-17 Z'

/** Lens-centred transform. Scaled down so the planchette at rest does not hide the middle letters. */
const place = (s: Pick<PlanchetteState, 'x' | 'y' | 'tilt'>) =>
  `translate(${(s.x * W).toFixed(2)} ${(s.y * H).toFixed(2)}) rotate(${s.tilt.toFixed(2)}) scale(0.78)`

const BoardKey = memo(function BoardKey({ k, active }: { k: string; active: boolean }) {
  const t = BOARD.get(k)!
  const special = t.kind === 'special'
  return (
    <text
      x={t.x * W}
      y={t.y * H}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={special ? (k === 'GOODBYE' ? 5.6 : 6.4) : 5.4}
      className={cn(
        special ? 'font-display font-bold' : 'font-mono font-bold',
        'transition-[fill] duration-150',
        active ? 'fill-ecto' : special ? 'fill-bone' : 'fill-bone/75',
      )}
    >
      {k}
    </text>
  )
})

/** Memoised so a keystroke only re-renders the button when emptiness flips. */
const SubmitButton = memo(function SubmitButton({ label, disabled }: { label: string; disabled: boolean }) {
  return (
    <StickerButton type="submit" icon={<Send strokeWidth={2} />} disabled={disabled} disabledReason="Write a brief first">
      {label}
    </StickerButton>
  )
})

/** Static decoration. Memoised: a keystroke re-renders the form, not the 40 letters; only the lit key changes. */
const Board = memo(function Board({ activeKey, gRef }: { activeKey: string | null; gRef: RefObject<SVGGElement | null> }) {
  return (
    <div aria-hidden className="pointer-events-none select-none rounded-card border-[3px] border-bone bg-crypt p-2 shadow-hard-lg">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="presentation" focusable="false">
        <rect x={3} y={3} width={W - 6} height={H - 6} rx={6} fill="none" className="stroke-rune" strokeWidth={0.8} strokeDasharray="2 2.4" />
        {/* crescent moon + a few stars */}
        <circle cx={W / 2} cy={9} r={4.2} className="fill-bone" />
        <circle cx={W / 2 + 1.9} cy={8.2} r={3.7} className="fill-crypt" />
        {[
          [64, 8],
          [97, 11],
          [72, 15],
          [90, 6.5],
        ].map(([x, y]) => (
          <path key={`${x}-${y}`} d={`M${x - 1.2},${y} H${x + 1.2} M${x},${y - 1.2} V${y + 1.2}`} className="stroke-violet" strokeWidth={0.6} strokeLinecap="round" />
        ))}
        {['YES', 'NO'].map((k) => (
          <BoardKey key={k} k={k} active={activeKey === k} />
        ))}
        {(ROW_ONE + ROW_TWO + DIGITS).split('').map((k) => (
          <BoardKey key={k} k={k} active={activeKey === k} />
        ))}
        <BoardKey k="GOODBYE" active={activeKey === 'GOODBYE'} />

        <g ref={gRef} transform={place({ x: REST.x, y: REST.y, tilt: 0 })}>
          <path d={BODY} transform="translate(2.2 2.6)" className="fill-ink" />
          <path d={BODY} className="fill-bone stroke-ink" strokeWidth={1.1} strokeLinejoin="round" />
          <circle cx={-8.5} cy={12} r={1.1} className="fill-ink/55" />
          <circle cx={8.5} cy={12} r={1.1} className="fill-ink/55" />
          <circle cx={0} cy={-9.5} r={1} className="fill-ink/55" />
          <circle r={5.8} className="fill-ecto/15 stroke-ink" strokeWidth={1.1} />
          <path d="M-3.4,-2.4 A4.2 4.2 0 0 1 0.4,-4.2" fill="none" className="stroke-bone" strokeWidth={0.7} strokeLinecap="round" />
          <circle r={0.7} className="fill-ink" />
        </g>
      </svg>
    </div>
  )
})

export function OuijaPrompt({
  value,
  onChange,
  onSubmit,
  label = 'Your brief',
  hint = 'The planchette follows what you type. Ctrl+Enter sends it.',
  placeholder = 'Tell the other side what to make...',
  maxLength = 280,
  name = 'brief',
  submitLabel = 'Send it across',
  disabled,
  staticBoard = false,
  className,
}: OuijaPromptProps) {
  const reducedMotion = useReducedMotion()
  const reduced = staticBoard || reducedMotion
  const id = useId()
  const hintId = `${id}-hint`
  const countId = `${id}-count`
  const gRef = useRef<SVGGElement>(null)
  const planchette = useRef<Planchette | null>(null)
  if (!planchette.current) planchette.current = createPlanchette()
  const raf = useRef(0)
  const last = useRef(0)
  const prev = useRef(value)
  const [activeKey, setActiveKey] = useState<string | null>(null)

  // Write the transform straight to the DOM (60 fps without re-rendering the board); React state only for the lit letter.
  const apply = useCallback((s: PlanchetteState) => {
    gRef.current?.setAttribute('transform', place(s))
    setActiveKey((k) => (k === s.activeKey ? k : s.activeKey))
  }, [])

  const kick = useCallback(() => {
    if (raf.current) return
    const step = (now: number) => {
      const dt = last.current ? now - last.current : 16
      last.current = now
      const s = planchette.current!.tick(dt)
      apply(s)
      if (s.settled) {
        raf.current = 0
        last.current = 0
      } else raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }, [apply])

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current)
      raf.current = 0
    },
    [],
  )

  const follow = useCallback(
    (targets: ReturnType<typeof targetsForInput>) => {
      if (targets.length === 0) return
      if (reduced) apply(planchette.current!.jumpTo(targets[targets.length - 1]))
      else {
        planchette.current!.enqueue(targets)
        kick()
      }
    },
    [reduced, apply, kick],
  )

  // The text is the source of truth; the planchette just follows it (typing, paste, delete, programmatic reset).
  useEffect(() => {
    const before = prev.current
    prev.current = value
    follow(targetsForInput(before, value))
  }, [value, follow])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (disabled || value.trim().length === 0) return
    const corner = targetForSubmit(value)
    if (corner) follow([corner])
    onSubmit?.(value)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      submit()
    }
  }

  const nearLimit = value.length >= maxLength * 0.9

  return (
    <form onSubmit={submit} className={cn('@container', className)} data-ouija-motion={reduced ? 'jump' : 'glide'}>
      <div className="grid gap-5 @xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @xl:items-start">
        <Board activeKey={activeKey} gRef={gRef} />
        <div className="flex flex-col gap-3">
          <label htmlFor={id} className="font-mono text-label uppercase tracking-label text-ash">
            {label}
          </label>
          <textarea
            id={id}
            name={name}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={maxLength}
            rows={5}
            disabled={disabled}
            placeholder={placeholder}
            aria-describedby={`${hintId} ${countId}`}
            className="min-h-32 w-full resize-y rounded-control border-[3px] border-bone bg-void p-3 font-sans text-body text-bone shadow-hard placeholder:text-dust focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ecto disabled:opacity-60"
          />
          <div className="flex items-center justify-between gap-3">
            <p id={hintId} className="text-small text-ash">
              {hint}
            </p>
            <span id={countId} className={cn('shrink-0 font-mono text-micro tabular-nums', nearLimit ? 'text-candy' : 'text-ash')}>
              {value.length}/{maxLength}
            </span>
          </div>
          <div>
            <SubmitButton label={submitLabel} disabled={disabled || value.trim().length === 0} />
          </div>
        </div>
      </div>
    </form>
  )
}
