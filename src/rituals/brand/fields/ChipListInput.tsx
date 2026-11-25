import { useId, useRef, useState, type ComponentProps } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Chip, Input } from '@/components/ui'
import { spring } from '@/styles/motion'
import { useSfx } from '@/engine/audio'

/**
 * A list of short strings edited as removable chips.
 * Enter or comma adds, paste splits on commas and new lines, duplicates (case-insensitive) say so inline,
 * Backspace on an empty input moves focus to the last chip's remove button. At the cap the input is disabled
 * and the reason is printed, not implied.
 */
interface Props extends Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'max'> {
  values: string[]
  onChange: (next: string[]) => void
  max: number
  maxLen: number
  /** "banned word" -> aria "Remove banned word cheap", "Already a banned word." */
  noun: string
  /** extra per-value rule; return a message to refuse the value */
  refuse?: (value: string, existing: string[]) => string | null
  chipTone?: ComponentProps<typeof Chip>['tone']
  emptyNote?: string
}

export function ChipListInput({ values, onChange, max, maxLen, noun, refuse, chipTone = 'neutral', emptyNote, ...inputProps }: Props) {
  const [text, setText] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const noteId = `chip-note-${useId()}`
  const listRef = useRef<HTMLUListElement>(null)
  const play = useSfx()
  const full = values.length >= max

  const add = (raw: string) => {
    const parts = raw
      .split(/[,\n]/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    if (!parts.length) return
    const next = [...values]
    let message: string | null = null
    // parts the user can still fix (too long, refused by a rule); duplicates are simply dropped
    const fixable: string[] = []
    for (const p of parts) {
      if (next.length >= max) {
        message = `${max} of ${max} ${noun}s. Remove one to add another.`
        break
      }
      if (p.length > maxLen) {
        message = `Keep a ${noun} to ${maxLen} characters or fewer.`
        fixable.push(p)
        continue
      }
      if (next.some((v) => v.toLowerCase() === p.toLowerCase())) {
        message = `"${p}" is already on the list.`
        continue
      }
      const refusal = refuse?.(p, next)
      if (refusal) {
        message = refusal
        fixable.push(p)
        continue
      }
      next.push(p)
    }
    if (next.length !== values.length) {
      onChange(next)
      play('uiPress')
    }
    setNote(message)
    // keep only what the user can fix. A duplicate is cleared, so Backspace on the empty input reaches the last chip.
    setText(fixable.join(', '))
  }

  const focusLastRemove = () => {
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('button')
    buttons?.[buttons.length - 1]?.focus()
  }

  return (
    <div className="flex flex-col gap-3">
      <Input
        {...inputProps}
        aria-describedby={[inputProps['aria-describedby'], note || full ? noteId : undefined].filter(Boolean).join(' ') || undefined}
        value={text}
        maxLength={maxLen * 3}
        disabled={full}
        placeholder={full ? `${max} of ${max} ${noun}s` : inputProps.placeholder}
        onChange={(e) => {
          setText(e.target.value)
          if (note) setNote(null)
          if (e.target.value.includes(',')) add(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add(text)
          } else if (e.key === 'Backspace' && text === '' && values.length) {
            focusLastRemove()
          }
        }}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text')
          if (/[,\n]/.test(pasted)) {
            e.preventDefault()
            add(text + pasted)
          }
        }}
        onBlur={() => {
          // never add on blur: a half-typed word would become a banned word or a phrase nobody wrote
          if (text.trim() && !note) setNote(`Press Enter to add "${text.trim()}".`)
        }}
      />
      {(note || full) && (
        <p id={noteId} role="status" className="text-small text-candy">
          {note ?? `${max} of ${max} ${noun}s. Remove one to add another.`}
        </p>
      )}
      {values.length === 0 && emptyNote ? (
        <p className="text-small text-dust">{emptyNote}</p>
      ) : (
        <ul ref={listRef} className="flex list-none flex-wrap gap-2" aria-label={`${noun}s`}>
          <AnimatePresence initial={false}>
            {values.map((v) => (
              <motion.li key={v.toLowerCase()} layout transition={spring.snappy} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }}>
                <Chip tone={chipTone} className="relative coarse:[&_button]:after:absolute coarse:[&_button]:after:-inset-3" onRemove={() => onChange(values.filter((x) => x !== v))} removeLabel={`Remove ${noun}`}>
                  {v}
                </Chip>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  )
}
