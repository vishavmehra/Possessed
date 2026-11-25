import type { WhisperInsights } from '@shared/whispers'
import { Chip, Panel } from '@/components/ui'
import { cn } from '@/lib/utils'
import { C } from './copy'
import { LANG_LONG, LANG_SHORT } from './view'

/** The counts, once, as a ledger (not four equal cards). Every figure is read from WhisperInsights.totals. */
export function SummaryLedger({ ins, grid }: { ins: WhisperInsights; grid: boolean }) {
  const t = ins.totals
  const noHistory = ins.topics.length > 0 && ins.topics.every((x) => x.trend.direction === 'insufficient')
  const rows: Array<{ k: string; label: string; value: string; hint?: string }> = [
    { k: 'questions', label: C.ledger.questions, value: String(t.questions) },
    { k: 'repeated', label: C.ledger.repeated, value: String(t.repeatedQuestions) },
    { k: 'unanswered', label: C.ledger.unanswered, value: String(t.unanswered), hint: C.ledger.unansweredHint },
    noHistory
      ? { k: 'emerging', label: C.ledger.emerging, value: '', hint: C.ledger.needsHistory }
      : { k: 'emerging', label: C.ledger.emerging, value: String(ins.emergingTopicIds.length), hint: C.ledger.emergingHint },
  ]
  return (
    <Panel as="section" variant="inset" padding="md" aria-label={C.ledger.title} className="flex flex-col gap-4">
      <dl className={cn(grid ? 'grid grid-cols-2 gap-x-4 gap-y-4' : 'flex flex-col divide-y divide-slab')}>
        {rows.map((r) => (
          <div key={r.k} className={cn('flex flex-col gap-0.5', !grid && 'py-3 first:pt-0 last:pb-0')}>
            <dt className="font-mono text-label uppercase text-dust">{r.label}</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2.5">
              {r.value !== '' && <span className="font-mono text-heading leading-none text-bone tabular-nums">{r.value}</span>}
              {r.hint && <span className={cn('text-small', r.value === '' ? 'text-ash' : 'text-dust')}>{r.hint}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2 border-t border-slab pt-3">
        <p className="font-mono text-label uppercase text-dust">{C.ledger.languages}</p>
        <ul className="flex list-none flex-wrap gap-1.5">
          {(['en', 'hi', 'hinglish'] as const).map((l) => (
            <li key={l}>
              <Chip size="sm" variant="outline" className={t.languages[l] === 0 ? 'opacity-60' : undefined}>
                <span aria-hidden>
                  {LANG_SHORT[l]} {t.languages[l]}
                </span>
                <span className="sr-only">
                  {LANG_LONG[l]}: {t.languages[l]}
                </span>
              </Chip>
            </li>
          ))}
        </ul>
      </div>
      {!t.percentagesReliable && (
        <div className="flex flex-col gap-1.5 border-t border-slab pt-3">
          <Chip tone="candy" size="sm" className="self-start">
            {C.ledger.small}
          </Chip>
          <p className="text-small text-ash">{C.ledger.smallHint(t.minSampleForPercentages)}</p>
        </div>
      )}
    </Panel>
  )
}
