import { useEffect } from 'react'
import { Link, useMatches } from 'react-router'
import type { Creature, Product } from '@shared/schemas'
import { useCrypt } from '@/state/crypt'
import { useImageUrl } from '@/services/images'
import { cn } from '@/lib/utils'

const KEY = 'possessed.activeCreature'
const remembered = () => {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

/**
 * The creature the user is working with: the route's :creatureId, else the last one visited this session,
 * else the newest own creature, else the newest demo creature. Feeds Possess/Haunt nav targets + the chip.
 */
export function useActiveSpecimen() {
  const matches = useMatches()
  const paramId = (matches.at(-1)?.params as Record<string, string | undefined> | undefined)?.creatureId ?? null
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const ready = useCrypt((s) => s.ready)

  useEffect(() => {
    if (!paramId) return
    try {
      sessionStorage.setItem(KEY, paramId)
    } catch {
      /* storage unavailable: chip falls back to the newest creature */
    }
  }, [paramId])

  const byId = (id: string | null) => (id ? creatures.find((c) => c.id === id) : undefined)
  const creature = byId(paramId) ?? byId(remembered()) ?? [...creatures].reverse().find((c) => !c.isDemo) ?? creatures.at(-1) ?? null
  const product = creature ? (products[creature.productId] ?? null) : null
  return { creature, product, ready, routeCreatureId: paramId, hasCreatures: creatures.length > 0 }
}

/** Compact specimen tag for the HUD (docs/03 §4.3): thumbnail, creature name, source product. */
export function SpecimenChip({ creature, product, compact = false }: { creature: Creature; product: Product | null; compact?: boolean }) {
  const src = useImageUrl(product?.cutout)
  return (
    <Link
      to={`/possess/${creature.id}`}
      // WCAG 2.5.3 Label in Name: the name starts with the visible text, in order (name, product, Demo tag), then adds context.
      // The {' '} between the spans below are real text nodes (layout-neutral in a flex row): axe joins sibling text with no separator.
      aria-label={`${creature.name}${product ? `, ${product.name}` : ''}${creature.isDemo && !compact ? ', Demo' : ''}. Active specimen. Open in the Possession Studio`}
      className={cn(
        'group paper relative inline-flex max-w-full -rotate-1 items-center gap-2.5 rounded-[6px] border-2 border-ink py-1 pr-3 pl-1 text-void shadow-hard-sm',
        'transition-transform duration-150 hover:-translate-y-px hover:rotate-0',
        compact && 'pr-1',
      )}
    >
      <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-void">
        {src ? <img src={src} alt="" className="size-full object-contain p-0.5" /> : <span className="size-3 rounded-full bg-ecto" />}
      </span>
      {!compact && (
        <span className="flex min-w-0 flex-col leading-none">
          <span className="truncate font-sans text-[0.8125rem] font-bold">{creature.name}</span>{' '}
          <span className="truncate font-mono text-micro uppercase text-void/70">{product?.name ?? 'Specimen'}</span>
        </span>
      )}{' '}
      {creature.isDemo && !compact && <span className="ml-1 rounded-[3px] bg-candy px-1 py-0.5 font-mono text-micro font-bold text-void uppercase">Demo</span>}
    </Link>
  )
}
