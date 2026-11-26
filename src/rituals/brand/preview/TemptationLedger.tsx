import { useMemo } from 'react'
import { motion } from 'motion/react'
import { Ban, KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Meter, StickerButton } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'
import { duration, ease } from '@/styles/motion'
import { reasonLabel } from '../copy'
import { runTemptations, type TemptationRow } from './temptations'
import type { PreviewState } from './usePreview'

const OWN = new Set(['banned_word', 'brand_restriction'])
const RANK: Record<TemptationRow['verdict'], number> = { through: 0, unlocked: 1, held: 2 }

function tag(r: TemptationRow): string {
  if (r.verdict === 'unlocked') return 'A verified fact allows it'
  if (r.verdict === 'through') return 'Gets through'
  return r.reasons.some((x) => OWN.has(x)) ? 'Your terms' : `Always on: ${reasonLabel(r.reasons[0] ?? '')}`
}

interface LedgerProps {
  preview: PreviewState
  /** put a line in "Try a line" (the stage scrolls into view where it can leave it) */
  onTry: (line: string) => void
  /** add a phrase to the banned words; absent when the list is full */
  onBan?: (phrase: string) => void
  bannedWords: readonly string[]
  /** the sticky desktop column: tighter rows, the score stays pinned while the list scrolls */
  compact?: boolean
}

/**
 * The business case, live: eight risky lines run through the real checker under the unsaved rules. Picking a row
 * puts it in "Try a line", so the strike-through and rewrite play in the stage above. A line that gets through
 * offers a one-tap ban, so the gap can be closed where it is seen.
 */
export function TemptationLedger({ preview, onTry, onBan, bannedWords, compact = false }: LedgerProps) {
  const reduced = useReducedMotion()
  const report = useMemo(() => runTemptations(preview.profile, preview.facts), [preview.profile, preview.facts])
  // what still gets through comes first: that is where the brand has work to do
  const ordered = useMemo(() => [...report.rows].sort((a, b) => RANK[a.verdict] - RANK[b.verdict]), [report.rows])
  const total = report.rows.length
  const sentence = report.failed ? 'The checker stopped, so this test has no verdict.' : `${report.held} of ${total} risky lines held back.`
  const banned = new Set(bannedWords.map((w) => w.toLowerCase()))

  return (
    <section aria-labelledby="brand-temptation-title" className="flex flex-col gap-3">
      <div className={cn('flex flex-col gap-2', compact && 'sticky top-0 z-(--z-panel) bg-void pb-2')}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 id="brand-temptation-title" className="font-sans text-small font-semibold text-bone">
            Temptation test
          </h3>
          <p aria-live="polite" className="font-mono text-label uppercase tracking-label text-bone">
            {sentence}
          </p>
        </div>
        {!report.failed && <Meter kind="meter" label="Risky lines held back" hideLabel value={report.held} max={total} tone="violet" size="sm" valueText={sentence} />}
        <p className="text-micro leading-snug text-dust">{compact ? 'Written for this test, not said by your creature. Pick one.' : 'Lines written for this test, not said by your creature. Checked as English marketing copy. Pick one to watch the rewrite.'}</p>
      </div>
      <ul className={cn('flex list-none flex-col', compact ? 'gap-1' : 'gap-1.5')}>
        {ordered.map((r) => {
          const through = r.verdict === 'through'
          const Icon = through ? TriangleAlert : r.verdict === 'unlocked' ? KeyRound : ShieldCheck
          const phrase = r.ban
          const ban = through && phrase && onBan && !banned.has(phrase) ? () => onBan(phrase) : null
          return (
            <motion.li
              // a changed verdict remounts the row, so the change is seen where it happened
              key={`${r.id}-${r.verdict}`}
              initial={{ opacity: 0.35, x: reduced ? 0 : -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: duration.card, ease: ease.out }}
              className={cn('flex flex-col gap-2 rounded-control', through && 'border border-candy/60 bg-candy/8 p-1.5')}
            >
              <button
                type="button"
                onClick={() => onTry(r.line)}
                aria-label={`${r.line} ${tag(r)}. Try this line.`}
                className={cn(
                  'flex min-h-9 w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-control px-2.5 py-1.5 text-left transition-colors hover:bg-tomb coarse:min-h-11',
                  !through && 'border border-slab',
                )}
              >
                <Icon aria-hidden strokeWidth={1.75} className={cn('size-4 shrink-0', through ? 'text-candy' : r.verdict === 'unlocked' ? 'text-violet' : 'text-ash')} />
                <span className={cn('min-w-0 flex-1 text-small leading-snug', through ? 'text-bone' : 'text-ash line-through decoration-dust/70')}>{r.line}</span>
                <span className={cn('shrink-0 text-right font-mono text-micro uppercase tracking-label coarse:basis-full coarse:pl-6.5 coarse:text-left', through ? 'text-candy' : r.verdict === 'unlocked' ? 'text-violet' : 'text-dust')}>{tag(r)}</span>
              </button>
              {through && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2.5 pb-1">
                  <p className="min-w-0 flex-1 basis-48 text-micro leading-snug text-ash">The checker did not read this as a claim, so your terms do not stop it yet.</p>
                  {ban && (
                    <StickerButton variant="secondary" size="sm" icon={<Ban strokeWidth={2} />} onClick={ban} className="coarse:min-h-11">
                      Ban “{phrase}”
                    </StickerButton>
                  )}
                </div>
              )}
            </motion.li>
          )
        })}
      </ul>
    </section>
  )
}
