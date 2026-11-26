import { useMemo } from 'react'
import { ChevronUp } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { DemoTag } from '@/components/ui'
import { cn } from '@/lib/utils'
import { runTemptations } from './temptations'
import type { PreviewState } from './usePreview'

/**
 * Mobile only: the living creature and the contract's live score above the form, so the phone view is never just
 * a form. The whole strip opens the full preview sheet.
 */
export function StageStrip({ preview, onOpen }: { preview: PreviewState; onOpen: () => void }) {
  const report = useMemo(() => runTemptations(preview.profile, preview.facts), [preview.profile, preview.facts])
  const { subject } = preview
  if (!subject) return null
  const total = report.rows.length
  const score = report.failed ? 'Checker stopped' : `${report.held} of ${total} risky lines held`
  const flagged = preview.flagged && !preview.failed

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open the live preview. ${subject.creature.name}${subject.creature.isDemo ? ' (demo creature)' : ''} would say: ${preview.bubbleText || 'nothing yet'}. ${preview.summary} ${score}.`}
      className="relative grid w-full grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 overflow-hidden rounded-panel border-2 border-slab bg-crypt py-2 pr-3 pl-1 text-left"
    >
      <span aria-hidden className="pointer-events-none relative h-36 w-24">
        <CreatureThumb creature={subject.creature} product={subject.product} pokeKey={preview.pokeKey} />
      </span>
      <span aria-hidden className="flex min-w-0 flex-col gap-2">
        <span className="font-mono text-micro uppercase tracking-label text-dust">{subject.creature.name} would say</span>
        {subject.creature.isDemo && <DemoTag label="Demo creature" className="self-start" />}
        <span className={cn('line-clamp-3 text-small leading-snug', preview.struck !== null ? 'text-ash line-through' : 'text-bone')}>{preview.bubbleText || 'Nothing yet.'}</span>
        <span className={cn('font-mono text-micro uppercase tracking-label', flagged ? 'text-candy' : 'text-ash')}>{flagged ? 'Guardrail rewrote this' : preview.summary}</span>
        <span className="flex items-center justify-between gap-2">
          <span className="font-mono text-micro uppercase tracking-label text-bone">{score}</span>
          <ChevronUp className="size-4 shrink-0 text-ash" strokeWidth={1.75} />
        </span>
        <span className="-mt-1 block h-1.5 overflow-hidden rounded-pill bg-tomb">
          <span className="block h-full rounded-pill bg-violet" style={{ width: `${total ? (report.held / total) * 100 : 0}%` }} />
        </span>
      </span>
    </button>
  )
}
