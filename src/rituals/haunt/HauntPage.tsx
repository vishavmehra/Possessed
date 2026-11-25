/**
 * Haunt (F32-F35). One route component, two views, decided by the path:
 *   /haunt/:creatureId  owner: phone-frame preview + QR seal + target + placement + whispers
 *   /h/:creatureId      shopper (bare shell): the product on the camera with its creature, plus Q&A
 * Legacy codes `/haunt/:id?mode=shopper` are replaced by `/h/:id`.
 */
import { useMemo } from 'react'
import { Navigate, useLocation, useParams } from 'react-router'
import { EmptyState } from '@/components/ui/EmptyState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { StickerLink } from '@/components/ui/StickerButton'
import { isValidCreatureId } from '@/engine/ar/qr'
import { useCrypt } from '@/state/crypt'
import { OwnerView } from './OwnerView'
import { ShopperExperience } from './ShopperExperience'
import { useBrand, usePlacement, useStoredTarget } from './useHauntData'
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

  if (!shopper && valid && new URLSearchParams(search).get('mode') === 'shopper') return <Navigate replace to={`/h/${creatureId}`} />
  if (valid && !ready) return <RitualLoader fullscreen label="Waking the creature…" />
  if (!valid || !subject) return <NotFound shopper={shopper} />
  return shopper ? (
    <ShopperView key={subject.creature.id} creature={subject.creature} product={subject.product} brand={brand} />
  ) : (
    <OwnerView key={subject.creature.id} creature={subject.creature} product={subject.product} brand={brand} />
  )
}

function ShopperView({ creature, product, brand }: { creature: Creature; product: Product; brand: ReturnType<typeof useBrand> }) {
  const { target } = useStoredTarget(product)
  const targetAspect = target?.info ? target.info.width / target.info.height : undefined
  const { placement, isCustom } = usePlacement(creature, product, targetAspect)
  // the owner's tuned scale wins; the untouched default is fitted to the real tracked label by the session
  return <ShopperExperience creature={creature} product={product} brand={brand} mode="shopper" placement={placement} fit={!isCustom} className="h-dvh" />
}

function NotFound({ shopper }: { shopper: boolean }) {
  return (
    <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] place-items-center px-(--gutter) py-16">
      <div className="max-w-xl">
        <h1 className="sr-only">Haunt: creature not found</h1>
        <EmptyState
          size="lg"
          sigil="haunt"
          slotLabel="Nobody home"
          title="No creature answers to that name."
          description="This link points to a creature this device does not know. Printed codes for creatures made on another device only work once the creator publishes them."
          actions={
            <StickerLink to="/crypt" variant="secondary">
              {shopper ? 'Meet the demo creatures' : 'Open the Crypt'}
            </StickerLink>
          }
        />
      </div>
    </div>
  )
}
