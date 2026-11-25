import { Check, TriangleAlert } from 'lucide-react'
import { Chip, StickerButton, VisuallyHidden } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { GuardrailFinding } from '@shared/guardrails'
import { CLAIM_REASONS, DISCLAIMER, REASON_FIX, reasonLabel } from '../copy'
import type { Segment } from './highlight'

/** The line exactly as written, with every flagged stretch underlined. The wavy line, the tag and the screen-reader text all carry the flag, never colour alone. */
export function HighlightedLine({ segments, empty, onPaper }: { segments: Segment[]; empty: string; onPaper?: boolean }) {
  if (!segments.length) return <p className="text-small text-dust">{empty}</p>
  return (
    <p className={cn('text-body leading-relaxed break-words', onPaper ? 'text-void' : 'text-bone')}>
      {segments.map((s, i) =>
        s.reasons.length ? (
          <mark key={i} data-flag className={cn('rounded-[3px] bg-candy/16 px-0.5 underline decoration-candy decoration-wavy decoration-2 underline-offset-4', onPaper ? 'text-void' : 'text-bone')}>
            {s.text}
            <VisuallyHidden> (flagged: {s.reasons.map(reasonLabel).join(', ')})</VisuallyHidden>
            <sup aria-hidden className={cn('ml-1 font-mono text-micro font-bold uppercase tracking-label', onPaper ? 'text-void' : 'text-candy')}>
              {s.reasons.map(reasonLabel).join(' + ')}
            </sup>
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  )
}

const SHOWN = 3

export function VerdictList({
  ok,
  failed,
  hasLine,
  findings,
  onAddFact,
}: {
  ok: boolean
  failed: boolean
  hasLine: boolean
  findings: readonly GuardrailFinding[]
  onAddFact: () => void
}) {
  if (failed) {
    return (
      <p className="flex items-start gap-2 text-small text-candy">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />
        The checker stopped. Your line was not judged, so it is shown as unapproved.
      </p>
    )
  }
  if (!hasLine) return <p className="text-small text-dust">Type a line to test it.</p>
  if (ok) {
    return (
      <div className="flex flex-col gap-2">
        <Chip tone="ecto" icon={<Check strokeWidth={2.5} />}>
          Passes every rule.
        </Chip>
        <p className="text-micro leading-snug text-dust">{DISCLAIMER}</p>
      </div>
    )
  }
  const claim = findings.some((f) => CLAIM_REASONS.has(f.reason))
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="flex list-none flex-col gap-2">
        {findings.slice(0, SHOWN).map((f, i) => (
          <li key={i} className="flex items-start gap-2 text-small text-bone">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-candy" strokeWidth={2} aria-hidden />
            <span className="min-w-0">
              <span className="font-mono text-micro uppercase tracking-label text-dust">Sentence {f.sentence + 1} </span>
              <strong className="font-semibold">{reasonLabel(f.reason)}</strong>
              <span className="text-ash">
                {' '}
                matched <q className="font-mono text-micro">{f.match}</q>.
              </span>{' '}
              <span className="text-ash">{REASON_FIX[f.reason as keyof typeof REASON_FIX] ?? ''}</span>
            </span>
          </li>
        ))}
      </ul>
      {findings.length > SHOWN && <p className="font-mono text-micro uppercase text-dust">And {findings.length - SHOWN} more</p>}
      {claim && (
        <StickerButton variant="ghost" size="sm" onClick={onAddFact} className="self-start">
          Add a verified fact
        </StickerButton>
      )}
      <p className="text-micro leading-snug text-dust">{DISCLAIMER}</p>
    </div>
  )
}
