import type { Creature, Product } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { cn } from '@/lib/utils'

/**
 * Setup: choose two contestants from the Crypt. Tap a creature to put it in the next free corner (A, then B);
 * with both corners taken a new pick replaces B; tap a chosen one again to take it back. Every card is a real button
 * with aria-pressed, so the whole thing works from the keyboard and by touch; the corner letter is written on the
 * card, not only coloured.
 */
export interface PickerEntry {
  creature: Creature
  product: Product
}

export interface ContestantPickerProps {
  entries: PickerEntry[]
  /** [A, B] creature ids (null = corner still empty) */
  chosen: readonly [string | null, string | null]
  onToggle: (creatureId: string) => void
  disabled?: boolean
}

export function ContestantPicker({ entries, chosen, onToggle, disabled }: ContestantPickerProps) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-5 border-b-4 border-slab pb-4 sm:grid-cols-3 xl:grid-cols-4" aria-label="Creatures in your Crypt">
      {entries.map(({ creature, product }) => {
        const corner = chosen[0] === creature.id ? 'A' : chosen[1] === creature.id ? 'B' : null
        const blocked = disabled
        return (
          <li key={creature.id} className="sm:max-xl:nth-[3n+2]:translate-y-3 xl:even:translate-y-3">
            <button
              type="button"
              aria-pressed={corner !== null}
              aria-disabled={blocked || undefined}
              onClick={() => !blocked && onToggle(creature.id)}
              className={cn(
                'group relative flex w-full flex-col overflow-hidden rounded-card border-2 bg-crypt text-left transition-[transform,border-color,box-shadow] duration-150 motion-off:transition-none',
                'focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus)',
                corner === 'A' && 'border-violet shadow-hard-violet',
                corner === 'B' && 'border-candy shadow-[4px_4px_0_0_var(--color-candy)]',
                corner === null && 'border-slab hover:border-rune',
                blocked && 'cursor-not-allowed opacity-45',
              )}
            >
              <span className="relative block aspect-square w-full bg-void/60">
                <CreatureThumb creature={creature} product={product} gaze={false} fps={corner ? 24 : 8} className="absolute inset-0 size-full" />
                {corner && (
                  <span
                    aria-hidden
                    className={cn(
                      'absolute left-2 top-2 grid size-8 place-items-center rounded-full border-2 border-ink font-display text-small text-void shadow-hard-sm',
                      corner === 'A' ? 'bg-violet' : 'bg-candy',
                    )}
                  >
                    {corner}
                  </span>
                )}
                              </span>
              <span className="flex flex-col gap-0.5 p-2.5">
                <span className="truncate font-sans text-small font-semibold text-bone">{creature.name}</span>
                <span className="truncate font-mono text-micro uppercase tracking-label text-ash">{getPersonality(creature.personalityCardId).name}</span>
                <span className="sr-only">{corner ? `Chosen as contestant ${corner}.` : 'Not chosen.'}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
