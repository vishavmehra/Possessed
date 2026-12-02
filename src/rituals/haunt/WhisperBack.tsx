/**
 * Whisper Back (F51) on the shopper page: the greeting a returning shopper meets, and the opt-in switch plus
 * "Forget my questions" control. State and storage live in useWhisperBack; nothing here is uploaded.
 */
import { useEffect, useRef, useState } from 'react'
import { Eraser, RotateCcw } from 'lucide-react'
import { StickerButton } from '@/components/ui/StickerButton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { MEMORY_NOTE, type WhisperBack } from './useWhisperBack'

/**
 * Rendered in the empty conversation log. A remembered question becomes the creature's first line, with the two ways
 * out (ask again, forget). After "Forget" the card gives way to a one-line confirmation that takes focus, so a
 * keyboard or screen-reader user is never dropped on <body>.
 */
export function WhisperGreeting({ wb, name, onAsk }: { wb: WhisperBack; name: string; onAsk: (question: string) => void }) {
  const noteRef = useRef<HTMLParagraphElement>(null)
  const [focusNote, setFocusNote] = useState(false)
  useEffect(() => {
    if (focusNote && wb.forgotten) noteRef.current?.focus({ preventScroll: true })
  }, [focusNote, wb.forgotten])

  if (wb.last) {
    const q = wb.last.question
    const shown = q.length > 160 ? `${q.slice(0, 157)}…` : q // a long question never fills the dock; asking again sends it whole
    return (
      <section aria-label={`${name} remembers you`} data-whisper-back="greeting" className="shrink-0 space-y-2 @4xl:mt-3">
        <p className="font-mono text-micro uppercase tracking-label text-ecto">
          {name} <span className="text-ash">Welcome back</span>
        </p>
        <p className="max-w-[62ch] text-body text-bone @4xl:text-lead @4xl:leading-snug">
          Last time you asked:{' '}
          <span className="box-decoration-clone break-words rounded-sticker border border-slab bg-tomb px-2 py-0.5 text-small text-bone @4xl:text-body">“{shown}”</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <StickerButton size="sm" variant="secondary" icon={<RotateCcw strokeWidth={1.75} />} className="min-h-11" onClick={() => onAsk(q)}>
            Ask it again
          </StickerButton>
          <StickerButton
            size="sm"
            variant="ghost"
            icon={<Eraser strokeWidth={1.75} />}
            className="min-h-11"
            onClick={() => {
              setFocusNote(true)
              wb.forget()
            }}
          >
            Forget my questions
          </StickerButton>
        </div>
        <p className="max-w-[62ch] text-micro leading-snug text-ash">{MEMORY_NOTE}</p>
      </section>
    )
  }
  if (wb.forgotten) {
    return (
      <p ref={noteRef} tabIndex={-1} role="status" data-whisper-back="forgotten" className="shrink-0 text-small text-ash outline-none">
        Forgotten. Nothing you asked is kept on this device.
      </p>
    )
  }
  return null
}

/**
 * The explicit opt-in (haunt requirement 4.7): a switch that starts OFF, with the one honest sentence, plus the
 * "Forget my questions" control once something is kept. Switching off also forgets. It never appears when storage is blocked.
 */
export function MemoryControls({ wb, justAsked, className }: { wb: WhisperBack; justAsked: string | undefined; className?: string }) {
  const switchRef = useRef<HTMLButtonElement>(null)
  if (!wb.available) return null
  return (
    <div className={cn('shrink-0 space-y-0.5', className)} data-whisper-back="controls">
      <div className="flex flex-wrap items-center gap-x-3">
        <label className="flex min-h-11 items-center gap-2 text-small text-ash">
          <Switch
            ref={switchRef}
            checked={wb.on}
            onCheckedChange={(on) => wb.setOn(on, justAsked)}
            aria-label="Remember my last question on this device"
          />
          Remember my last question on this device
        </label>
        {wb.kept && (
          <StickerButton
            size="sm"
            variant="ghost"
            icon={<Eraser strokeWidth={1.75} />}
            className="min-h-11"
            onClick={() => {
              wb.forget()
              switchRef.current?.focus({ preventScroll: true })
            }}
          >
            Forget my questions
          </StickerButton>
        )}
      </div>
      <p className="max-w-[62ch] text-micro leading-snug text-ash">{MEMORY_NOTE}</p>
    </div>
  )
}
