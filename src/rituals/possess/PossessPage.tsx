import { useParams } from 'react-router'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { StickerLink } from '@/components/ui/StickerButton'
import { useCrypt } from '@/state/crypt'
import { PossessStudio } from './PossessStudio'

/** /possess/:creatureId: resolves the creature from the Crypt, then mounts one studio per id (keyed, so a/b never share state). */
export default function PossessPage() {
  const { creatureId = '' } = useParams()
  const ready = useCrypt((s) => s.ready)
  const creature = useCrypt((s) => s.creatures.find((c) => c.id === creatureId))
  const product = useCrypt((s) => (creature ? s.products[creature.productId] : undefined))

  if (!ready)
    return (
      <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] place-items-center px-(--gutter)">
        <RitualLoader label="Preparing the creature engine…" size="lg" />
      </div>
    )

  if (!creature)
    return (
      <div className="grid min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] place-items-center px-(--gutter) py-12">
        <div className="flex flex-col gap-6">
          <h1 className="font-display text-display text-bone">No such specimen</h1>
          <EmptyState
            title="This id is not in your Crypt."
            description="It may have been exorcised, or the link points to another device. Creatures live in this browser only."
            slotLabel="No soul"
            actions={
              <>
                <StickerLink to="/crypt" variant="primary">
                  Open the Crypt
                </StickerLink>
                <StickerLink to="/summon" variant="secondary">
                  Summon a new one
                </StickerLink>
              </>
            }
          />
        </div>
      </div>
    )

  if (!product)
    return (
      <div className="mx-auto max-w-2xl px-(--gutter) py-16">
        <h1 className="sr-only">{creature.name}</h1>
        <ErrorState
          title="This specimen is missing its product."
          whatFailed={`${creature.name} points to a product that is no longer in this browser's Crypt, so it has no body to possess.`}
          dataSafe="The creature record itself is untouched."
          onRetry={() => window.location.reload()}
          retryLabel="Reload"
          secondaryAction={
            <StickerLink to="/crypt" variant="ghost">
              Back to the Crypt
            </StickerLink>
          }
        />
      </div>
    )

  return <PossessStudio key={creature.id} initial={creature} product={product} />
}
