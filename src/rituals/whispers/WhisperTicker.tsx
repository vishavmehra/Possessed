import type { RecentWhisper } from '@shared/whispers'
import { Marquee } from '@/components/ui'
import { useReducedMotion } from '@/state/session'
import { C } from './copy'
import { langAttr } from './view'

const SHOWN = 12
const SHOWN_STATIC = 2

/**
 * The shelf, whispering: the newest anonymised questions of the active data source drifting past in one band.
 * Every line is a real stored row (the same rows as Recent questions); nothing is typed in here. Demo rows are
 * named as demo in the band's accessible name. Reduced motion: two quotes on one static line, nothing scrolls.
 */
export function WhisperTicker({ recent, demo }: { recent: readonly RecentWhisper[]; demo: boolean }) {
  const reduced = useReducedMotion()
  const label = demo ? C.ticker.demoLabel : C.ticker.label
  if (recent.length < 3) return null
  if (reduced) {
    return (
      <ul aria-label={label} data-demo={demo ? '' : undefined} className="m-0 flex list-none flex-col gap-1 border-y border-slab py-2.5 sm:flex-row sm:gap-8">
        {recent.slice(0, SHOWN_STATIC).map((r) => (
          <li key={r.id} lang={langAttr(r.language)} className="min-w-0 truncate font-mono text-small text-ash">
            {`“${r.question}”`}
          </li>
        ))}
      </ul>
    )
  }
  const rows = recent.slice(0, SHOWN)
  return (
    <div className="overflow-hidden border-y border-slab py-2.5 [mask-image:linear-gradient(to_right,transparent,black_5%,black_95%,transparent)]" data-demo={demo ? '' : undefined}>
      <Marquee label={label} duration={Math.max(40, rows.length * 6)} gap="2rem">
        {rows.map((r) => (
          <span key={r.id} lang={langAttr(r.language)} className="inline-flex shrink-0 items-center gap-8 font-mono text-small whitespace-nowrap text-ash">
            {`“${r.question}”`}
            <span aria-hidden className="text-rune">
              /
            </span>
          </span>
        ))}
      </Marquee>
    </div>
  )
}
