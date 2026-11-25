import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, MessageSquare, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { Chip, IconButton, Input, StickerButton } from '@/components/ui'
import { cn } from '@/lib/utils'
import { MODEL_REACH, isEnforced } from '../brandDraft'

/**
 * Free-text rows (voice rules, restrictions). Every row says honestly what happens to it:
 *   Enforced                     the guardrail checker parsed a phrase or topic out of it and blocks it
 *   Sent to the creature only    it is an instruction to the model; nothing checks the reply against it
 * Dashed dividers mark where the models stop reading (the checker always reads every row).
 * Rows reorder with buttons; there is no drag-only gesture.
 */
interface Props {
  idBase: string
  kind: 'rules' | 'restrictions'
  values: string[]
  onChange: (next: string[]) => void
  max: number
  maxLen: number
  noun: string
  /** how many derived rules sit in front of these in the profile (the approved-phrases rule) */
  offset?: number
  placeholder: string
  /** id of the add button so an error summary can focus it */
  addId?: string
  /** id of an error message about the list as a whole, linked to the Add button */
  describedBy?: string
}

export function RuleListInput({ idBase, kind, values, onChange, max, maxLen, noun, offset = 0, placeholder, addId, describedBy }: Props) {
  const deferred = useDeferredValue(values)
  const enforced = useMemo(() => deferred.map((v) => isEnforced(v, kind)), [deferred, kind])
  const [announce, setAnnounce] = useState('')
  const focusNext = useRef<{ index: number; what: 'up' | 'down' | 'input' } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const full = values.length >= max
  const convoLimit = kind === 'rules' ? MODEL_REACH.conversation.rules : MODEL_REACH.conversation.restrictions
  const reelLimit = kind === 'rules' ? MODEL_REACH.reel.rules : MODEL_REACH.reel.restrictions

  useEffect(() => {
    const f = focusNext.current
    if (!f) return
    focusNext.current = null
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-row="${f.index}"]`)
    if (f.what === 'input') row?.querySelector<HTMLElement>('input')?.focus()
    else {
      // the button we just used may now be disabled (top or bottom row): fall back to the other one
      const other = f.what === 'up' ? 'down' : 'up'
      const target = row?.querySelector<HTMLElement>(`[data-move="${f.what}"]:not(:disabled)`) ?? row?.querySelector<HTMLElement>(`[data-move="${other}"]:not(:disabled)`)
      target?.focus()
    }
  })

  const set = (i: number, v: string) => onChange(values.map((x, k) => (k === i ? v : x)))
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= values.length) return
    const next = [...values]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
    focusNext.current = { index: j, what: dir === -1 ? 'up' : 'down' }
    setAnnounce(`${noun} moved to position ${j + 1} of ${values.length}.`)
  }
  const remove = (i: number) => {
    onChange(values.filter((_, k) => k !== i))
    setAnnounce(`${noun} ${i + 1} removed.`)
  }
  const add = () => {
    onChange([...values, ''])
    focusNext.current = { index: values.length, what: 'input' }
  }

  // the divider goes between profile positions: conversations read the first N including the derived rule
  const dividerAfter = (limit: number) => limit - offset - 1

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      <ol className="flex list-none flex-col gap-2.5">
        {values.map((v, i) => {
          const isEnf = enforced[i] ?? false
          const profileIndex = i + offset
          const beyondConvo = profileIndex >= convoLimit
          const beyondReel = profileIndex >= reelLimit
          return (
            <li key={i} data-row={i} className="flex flex-col gap-2.5">
              <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr_auto]">
                <span aria-hidden className="mt-3 w-6 font-mono text-label text-dust tabular-nums">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <Input
                    id={`${idBase}-${i}`}
                    aria-label={`${noun} ${i + 1}`}
                    value={v}
                    maxLength={maxLen}
                    placeholder={placeholder}
                    onChange={(e) => set(i, e.target.value)}
                  />
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {v.trim() ? (
                      isEnf ? (
                        <Chip size="sm" tone="neutral" variant="outline" icon={<ShieldCheck strokeWidth={2} />} title="The checker parsed a phrase or topic out of this line and blocks it in replies.">
                          Enforced
                        </Chip>
                      ) : (
                        <Chip size="sm" tone="neutral" variant="outline" icon={<MessageSquare strokeWidth={2} />} title="This is an instruction to the creature. Nothing checks its replies against it.">
                          Sent to the creature only
                        </Chip>
                      )
                    ) : null}
                    {v.length > MODEL_REACH.conversation.chars && (
                      <span className="font-mono text-micro uppercase text-dust">Models read the first {MODEL_REACH.conversation.chars} characters</span>
                    )}
                    {v.trim() && beyondConvo && (
                      <span className="font-mono text-micro uppercase text-dust">{beyondReel ? 'Checker only' : 'Reels read this, conversations do not'}</span>
                    )}
                  </div>
                </div>
                <div className="col-span-2 flex items-center gap-1 sm:col-span-1 sm:mt-1">
                  <IconButton data-move="up" label={`Move ${noun} ${i + 1} up`} size="sm" icon={<ArrowUp strokeWidth={2} />} disabled={i === 0} onClick={() => move(i, -1)} className="coarse:size-11" />
                  <IconButton data-move="down" label={`Move ${noun} ${i + 1} down`} size="sm" icon={<ArrowDown strokeWidth={2} />} disabled={i === values.length - 1} onClick={() => move(i, 1)} className="coarse:size-11" />
                  <IconButton label={`Remove ${noun} ${i + 1}`} size="sm" icon={<Trash2 strokeWidth={2} />} onClick={() => remove(i)} className="coarse:size-11" />
                </div>
              </div>
              {i === dividerAfter(convoLimit) && i < values.length - 1 && <Divider>Conversations stop reading here</Divider>}
              {i === dividerAfter(reelLimit) && i < values.length - 1 && <Divider>Reel scripts stop reading here</Divider>}
            </li>
          )
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <StickerButton
          id={addId}
          aria-describedby={describedBy}
          variant="secondary"
          size="sm"
          className="coarse:min-h-11"
          icon={<Plus strokeWidth={2} />}
          onClick={add}
          disabled={full}
          disabledReason={`${max} of ${max} ${noun}s. Remove one to add another.`}
        >
          Add a {noun}
        </StickerButton>
        <span className={cn('font-mono text-micro tabular-nums', full ? 'text-candy' : 'text-dust')}>
          {values.length} / {max}
        </span>
      </div>
      <p role="status" className="sr-only">
        {announce}
      </p>
    </div>
  )
}

function Divider({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-3 pl-9" aria-hidden>
      <span className="h-0 flex-1 border-t-2 border-dashed border-rune" />
      <span className="font-mono text-micro uppercase tracking-label text-dust">{children}</span>
      <span className="h-0 flex-1 border-t-2 border-dashed border-rune" />
    </div>
  )
}
