/**
 * Haunt (F32-F35). One route component, two views, decided by the path:
 *   /haunt/:creatureId  owner: phone-frame preview + QR seal + target + placement + whispers
 *   /h/:creatureId      shopper (bare shell): the product on the camera with its creature, plus Q&A
 * Legacy codes `/haunt/:id?mode=shopper` are replaced by `/h/:id`.
 *
 * A shopper link resolves in two steps: this device's Crypt first (demo creatures and the owner's own), else the shelf:
 * a creature its owner published is fetched from the Worker (useRemoteCreature) and shown without being stored here.
 */
import { useMemo } from 'react'
import { Navigate, useLocation, useParams } from 'react-router'
import { EmptyState } from '@/components/ui/EmptyState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { isValidCreatureId } from '@/engine/ar/qr'
import { useCrypt } from '@/state/crypt'
import { OwnerView } from './OwnerView'
import { ShopperExperience } from './ShopperExperience'
import { useBrand, usePlacement, useStoredTarget } from './useHauntData'
import { useRemoteCreature } from './useRemoteCreature'
import type { Creature, Product } from '@shared/schemas'

export default function HauntPage() {
  const { creatureId = '' } = useParams()
  const { pathname, search } = useLocation()
  const shopper = pathname.startsWith('/h/')
  const ready = useCrypt((s) => s.ready)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const valid = isValidCreatureId(creatureId)

  const subject = useMemo(() => {
    const creature = creatures.find((c) => c.id === creatureId)
    const product = creature ? products[creature.productId] : undefined
    return creature && product ? { creature, product } : null
  }, [creatures, products, creatureId])
  const brand = useBrand(subject?.product.brandId)
  // not in this Crypt: a shopper's phone may still find it on the shelf
  const shelf = useRemoteCreature(creatureId, shopper && valid && ready && !subject)

  if (!shopper && valid && new URLSearchParams(search).get('mode') === 'shopper') return <Navigate replace to={`/h/${creatureId}`} />
  if (valid && !ready) return <RitualLoader fullscreen label="Waking the creature…" />
  if (shopper && valid && !subject) {
    const s = shelf.state
    if (s.status === 'ready') return <ShopperView key={s.creature.id} creature={s.creature} product={s.product} brand={null} remote />
    if (s.status === 'idle' || s.status === 'loading') return <RitualLoader fullscreen label="Fetching it from the shelf…" />
    return <NotFound shopper kind={s.status} message={s.status === 'error' ? s.message : undefined} onRetry={shelf.retry} />
  }
  if (!valid || !subject) return <NotFound shopper={shopper} kind="unknown" />
  return shopper ? (
    <ShopperView key={subject.creature.id} creature={subject.creature} product={subject.product} brand={brand} />
  ) : (
    <OwnerView key={subject.creature.id} creature={subject.creature} product={subject.product} brand={brand} />
  )
}

function ShopperView({ creature, product, brand, remote = false }: { creature: Creature; product: Product; brand: ReturnType<typeof useBrand>; remote?: boolean }) {
  const { target } = useStoredTarget(product)
  const targetAspect = target?.info ? target.info.width / target.info.height : undefined
  const { placement, isCustom } = usePlacement(creature, product, targetAspect)
  // the owner's tuned scale wins; the untouched default is fitted to the real tracked label by the session
  return <ShopperExperience creature={creature} product={product} brand={brand} mode="shopper" placement={placement} fit={!isCustom} remote={remote} className="h-dvh" />
}

type Missing = 'unknown' | 'gone' | 'offline' | 'error'

const COPY: Record<Missing, { sr: string; title: string; description: string }> = {
  unknown: {
    sr: 'Haunt: creature not found',
    title: 'No creature answers to that name.',
    description: 'This link points to a creature this device does not know. A creature made on another device only opens here once its owner publishes it.',
  },
  gone: {
    sr: 'Haunt: creature is no longer on the shelf',
    title: 'This creature has left the shelf.',
    description: 'Its owner took it down, or it was never published. Ask whoever gave you this code for a new one.',
  },
  offline: {
    sr: 'Haunt: the shelf could not be reached',
    title: 'The shelf is out of reach.',
    description: 'Possessed could not be reached from this phone. Check your connection, then try again.',
  },
  error: {
    sr: 'Haunt: the shelf could not be read',
    title: 'The shelf stumbled.',
    description: 'Something went wrong while fetching this creature. Try again in a moment.',
  },
}

function NotFound({ shopper, kind, message, onRetry }: { shopper: boolean; kind: Missing; message?: string; onRetry?: () => void }) {
  const c = COPY[kind]
  return (
    <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] place-items-center px-(--gutter) py-16">
      <div className="max-w-xl">
        <h1 className="sr-only">{c.sr}</h1>
        <EmptyState
          size="lg"
          sigil="haunt"
          slotLabel={kind === 'unknown' ? 'Nobody home' : kind === 'gone' ? 'Off the shelf' : 'No signal'}
          title={c.title}
          description={kind === 'error' && message ? `${c.description} (${message})` : c.description}
          actions={
            <>
              {onRetry && (kind === 'offline' || kind === 'error') && (
                <StickerButton variant="primary" onClick={onRetry}>
                  Try again
                </StickerButton>
              )}
              <StickerLink to="/crypt" variant="secondary">
                {shopper ? 'Meet the demo creatures' : 'Open the Crypt'}
              </StickerLink>
            </>
          }
        />
      </div>
    </div>
  )
}
