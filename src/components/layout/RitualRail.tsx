import { Link } from 'react-router'
import { Sigil } from '@/components/ui/Sigil'
import { WithTooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { RITUALS, type RitualNav } from './nav'

/**
 * Desktop ritual rail (≥ lg): a painted-metal strip, five numbered ritual stations joined by a suture.
 * The current ritual's sigil becomes a die-cut sticker slapped onto the rail (aria-current="page").
 */
export function RitualRail({ pathname, creatureId }: { pathname: string; creatureId: string | null }) {
  return (
    <nav
      aria-label="Rituals"
      className="fixed inset-y-0 left-0 z-(--z-shell) hidden w-(--rail-w) flex-col items-center border-r border-slab bg-crypt lg:flex"
    >
      {/* brushed-metal sheen */}
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.025)_45%,transparent)]" />

      <WithTooltip label="Possessed: the Entrance" side="right">
        <Link to="/" className="relative mt-4 grid size-12 place-items-center rounded-sticker text-ecto transition-transform duration-150 hover:-rotate-6" aria-label="Possessed, back to the Entrance">
          <Sigil name="mark" size={34} strokeWidth={1.6} />
        </Link>
      </WithTooltip>

      <ol className="relative mt-7 flex flex-col items-center gap-2">
        {/* the suture joining the five rituals */}
        <span aria-hidden className="absolute top-7 bottom-9 left-1/2 w-0 -translate-x-1/2 border-l-2 border-dashed border-rune" />
        {RITUALS.map((r) => (
          <RailStation key={r.id} ritual={r} current={pathname.startsWith(r.match)} to={r.to(creatureId)} />
        ))}
      </ol>

      {/* Engine test benches exist only in development builds (see src/app/routes.tsx). */}
      {import.meta.env.DEV && (
      <div className="mt-auto mb-5 flex flex-col items-center gap-2">
        <WithTooltip label="The Lab: style guide and engine sandboxes" side="right">
          <Link
            to="/lab"
            aria-current={pathname.startsWith('/lab') ? 'page' : undefined}
            className="grid size-11 place-items-center rounded-control text-dust transition-colors hover:bg-tomb hover:text-bone aria-[current=page]:text-ecto"
          >
            <Sigil name="lab" size={20} />
            <span className="sr-only">The Lab</span>
          </Link>
        </WithTooltip>
      </div>
      )}
    </nav>
  )
}

function RailStation({ ritual, current, to }: { ritual: RitualNav; current: boolean; to: string }) {
  return (
    <li className="relative">
      <WithTooltip label={ritual.hint} side="right">
        <Link
          to={to}
          aria-current={current ? 'page' : undefined}
          className={cn(
            'group relative flex w-[76px] flex-col items-center gap-1.5 rounded-panel pt-1.5 pb-2 transition-colors duration-150',
            current ? 'text-bone' : 'text-ash hover:text-bone',
          )}
        >
          <span className="relative grid size-12 place-items-center rounded-sticker bg-crypt">
            {current ? (
              <span
                aria-hidden
                className="station-sticker absolute inset-0 rounded-sticker border-2 border-ink bg-ecto shadow-[3px_3px_0_0_var(--color-bone)]"
                style={{ ['--slap-rot' as string]: '-5deg' }}
              />
            ) : (
              <span aria-hidden className="absolute inset-1 rounded-control border border-transparent transition-colors group-hover:border-rune group-hover:bg-tomb" />
            )}
            <Sigil name={ritual.sigil} size={24} className={cn('relative', current && 'text-void')} />
          </span>
          <span className="relative flex items-baseline gap-1 bg-crypt px-1 py-0.5 font-mono text-micro uppercase leading-none">
            <span className={cn('text-[0.625rem]', current ? 'text-ecto' : 'text-dust')} aria-hidden>
              {ritual.numeral}
            </span>
            <span className="tracking-[0.08em]">{ritual.label}</span>
          </span>
        </Link>
      </WithTooltip>
    </li>
  )
}
