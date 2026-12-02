import { Sigil } from '@/components/ui/Sigil'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { COPY } from '../copy'
import type { RitualId } from './BeatFrame'

const STEPS: Array<{ id: RitualId; numeral: string; label: string }> = [
  { id: 'summon', numeral: 'I', label: COPY.rite.summon.title },
  { id: 'possess', numeral: 'II', label: COPY.rite.possess.title },
  { id: 'stitch', numeral: 'III', label: COPY.rite.stitch.title },
  { id: 'unleash', numeral: 'IV', label: COPY.rite.unleash.title },
  { id: 'haunt', numeral: 'V', label: COPY.rite.haunt.title },
]

/** In-page rail (desktop only): five anchors, aria-current follows scroll and clicks, each focuses its beat heading. */
export function RiteRail({ active, onJump }: { active: RitualId | null; onJump: (id: RitualId) => void }) {
  const reduced = useReducedMotion()
  const index = active ? STEPS.findIndex((s) => s.id === active) : -1
  return (
    <nav aria-label={COPY.rail} className="hidden lg:block">
      <div data-silk-avoid className="sticky top-28">
        <span aria-hidden className="absolute top-[1.375rem] bottom-[1.375rem] left-[1.375rem] w-px bg-rune" />
        <span
          aria-hidden
          className={cn('absolute top-[1.375rem] left-[1.375rem] w-px bg-violet', !reduced && 'transition-[height] duration-500')}
          style={{ height: `${Math.max(0, index) * 3.125}rem` }}
        />
        <ol className="relative flex flex-col gap-1.5">
        {STEPS.map((s, i) => {
          const current = s.id === active
          const passed = index >= 0 && i < index
          return (
            <li key={s.id}>
              <a
                href={`#rite-${s.id}`}
                aria-current={current ? 'step' : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  onJump(s.id)
                }}
                className={cn(
                  'group relative flex min-h-11 items-center gap-3 rounded-pill pr-3 font-mono text-label uppercase tracking-label transition-colors',
                  current ? 'text-bone' : 'text-dust hover:text-bone',
                )}
              >
                <span
                  className={cn(
                    'relative grid size-11 shrink-0 place-items-center rounded-full border-2 bg-void transition-colors',
                    current ? 'border-violet text-violet shadow-hard-violet' : passed ? 'border-violet/60 text-violet/80' : 'border-rune text-dust group-hover:border-bone/50',
                  )}
                >
                  <Sigil name={s.id} size={20} />
                </span>
                <span className="flex flex-col leading-tight">
                  <span className="text-micro text-dust">{s.numeral}</span>
                  <span className={cn(current ? 'text-bone' : 'text-dust group-hover:text-bone group-focus-visible:text-bone', 'transition-colors')}>{s.label}</span>
                </span>
              </a>
            </li>
          )
        })}
        </ol>
      </div>
    </nav>
  )
}
