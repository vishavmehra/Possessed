/**
 * "Publish to the shelf": the owner's switch that lets other phones open this creature. A QR made for a creature that
 * only lives in this browser cannot work anywhere else; publishing uploads a small public copy (publishLib says exactly
 * what) and the seal then carries the shelf id. Unpublishing deletes the copy.
 */
import { useMemo, useState } from 'react'
import { CloudUpload, Copy, RefreshCw, Trash2 } from 'lucide-react'
import type { Creature, Product } from '@shared/schemas'
import { ErrorState } from '@/components/ui/ErrorState'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { useSfx } from '@/engine/audio'
import { useImageUrl } from '@/services/images'
import type { PublishError } from '@/services/publish'
import { PUBLISH_PRIVACY_NOTE, shareableFacts } from './publishLib'
import type { usePublish } from './usePublish'

const H2 = 'font-sans text-heading font-semibold text-bone'
const STEPS = ['Shrinking the cut-out', 'Carrying it to the shelf']

const sameSet = (a: Iterable<string>, b: Iterable<string>) => {
  const x = new Set([...a].map((k) => k.toLowerCase()))
  const y = new Set([...b].map((k) => k.toLowerCase()))
  return x.size === y.size && [...x].every((k) => y.has(k))
}

/** the plain-language line under an error: what to do next, with the wait when the limiter asked for one */
function advice(e: PublishError): string[] {
  switch (e.code) {
    case 'RATE_LIMITED':
      return [e.retryAfterSec ? `Try again in about ${Math.max(1, Math.ceil(e.retryAfterSec / 60))} minutes.` : 'Try again later.']
    case 'OFFLINE':
      return ['Check your connection, then try again.']
    case 'UNAVAILABLE':
      return ['The creature keeps working on this device. Try publishing again later.']
    case 'FORBIDDEN':
      return ['This device does not hold the key for that shelf copy.']
    default:
      return []
  }
}

/** `pub` comes from usePublish in OwnerView, because the seal and the label kit need the shelf id too. */
export function PublishPanel({ creature, product, url, pub }: { creature: Creature; product: Product; url: string | null; pub: ReturnType<typeof usePublish> }) {
  const { phase, publish, unpublish, dismiss, record } = pub
  const play = useSfx()
  const facts = useMemo(() => shareableFacts(product), [product])
  const unverified = useMemo(() => new Set([...product.facts, ...product.identity.productFacts].filter((f) => !f.verified).map((f) => f.key.trim().toLowerCase())).size, [product])
  const [picked, setPicked] = useState<string[] | null>(null)
  const [confirming, setConfirming] = useState(false)
  const cutout = useImageUrl(product.cutout)

  // verified facts start ticked; a published creature starts from what it published
  const defaults = record?.factKeys ?? facts.map((f) => f.key)
  const ticked = picked ?? defaults
  const isOn = (key: string) => ticked.some((k) => k.toLowerCase() === key.toLowerCase())
  const toggle = (key: string) => setPicked(isOn(key) ? ticked.filter((k) => k.toLowerCase() !== key.toLowerCase()) : [...ticked, key])

  const stale = record ? creature.updatedAt > record.publishedAt : false
  const factsChanged = record ? !sameSet(ticked, record.factKeys) : false

  const done = (msg: string) => {
    play('successChime')
    toast.success(msg)
  }
  const doPublish = async (existing?: NonNullable<typeof record>) => {
    if (await publish(ticked, existing)) done(existing ? 'Shelf copy updated' : 'On the shelf')
  }
  const doUnpublish = async () => {
    if (record && (await unpublish(record))) done('Taken off the shelf')
    setConfirming(false)
  }
  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Could not copy. Select the link and copy it yourself.')
    }
  }

  const working = phase.kind === 'working' || phase.kind === 'unpublishing'
  const published = phase.kind === 'published' || phase.kind === 'unpublishing'

  const factList = (
    <fieldset className="space-y-2" disabled={working}>
      <legend className="text-small font-semibold text-bone">Label facts to share</legend>
      {facts.length === 0 ? (
        <p className="text-small text-ash">No verified label facts yet. Shoppers can still talk to {creature.name}, but it will say it cannot confirm anything on the label.</p>
      ) : (
        <ul className="space-y-1">
          {facts.map((f) => (
            <li key={f.key}>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-slab px-3 py-2 text-small text-bone has-[:checked]:border-ecto/60">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-(--color-ecto)" checked={isOn(f.key)} onChange={() => toggle(f.key)} />
                <span className="min-w-0">
                  <span className="font-semibold">{f.key}</span>
                  <span className="text-ash">: {f.value}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {unverified > 0 && (
        <p className="text-small text-ash">
          {unverified} unverified {unverified === 1 ? 'fact stays' : 'facts stay'} private.
        </p>
      )}
    </fieldset>
  )

  return (
    <Panel className="space-y-4" aria-labelledby="haunt-publish-title" data-publish={phase.kind}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="haunt-publish-title" className={H2}>
          Publish to the shelf
        </h2>
        {published && (
          <Stamp tone="ecto" animate rotate={4}>
            On the shelf
          </Stamp>
        )}
      </div>

      {phase.kind === 'checking' ? (
        <p className="font-mono text-micro uppercase tracking-label text-ash" role="status">
          Checking the shelf…
        </p>
      ) : phase.kind === 'working' ? (
        <RitualLoader
          size="sm"
          layout="inline"
          steps={STEPS}
          activeStep={phase.step}
          label={phase.update ? 'Updating the shelf copy' : 'Putting it on the shelf'}
          detail="Only the cut-out and the fields listed here are sent."
        />
      ) : phase.kind === 'error' ? (
        <ErrorState
          title={phase.during === 'unpublish' ? 'It is still on the shelf.' : phase.during === 'update' ? 'The shelf copy was not updated.' : 'It did not reach the shelf.'}
          whatFailed={phase.error.message}
          dataSafe={phase.during === 'unpublish' ? 'Nothing changed. The public copy is still there.' : 'Nothing changed on this device.'}
          suggestions={advice(phase.error)}
          onRetry={() => {
            const r = phase.record
            dismiss()
            if (phase.during === 'unpublish') void (r ? unpublish(r) : undefined)
            else void publish(ticked, r ?? undefined)
          }}
          secondaryAction={
            <StickerButton size="sm" variant="ghost" className="coarse:min-h-11" onClick={dismiss}>
              Dismiss
            </StickerButton>
          }
          announce
        />
      ) : published && record ? (
        <div className="space-y-4">
          <p className="text-small text-bone">
            Any phone that scans the seal can wake {creature.name}. Published {record.publishedAt.slice(0, 10)}.
          </p>
          {url && (
            <p className="rounded-control border border-slab bg-void/60 px-3 py-2 font-mono text-small break-all text-bone">
              <span className="sr-only">Public link </span>
              {url}
            </p>
          )}
          {stale && (
            <p className="rounded-control border border-candy/40 bg-candy/10 px-3 py-2 text-small text-bone" role="status">
              <span className="font-mono text-micro font-bold tracking-label text-candy">CHANGED.</span> {creature.name} was edited after it was published. Update the shelf copy; the seal
              stays the same.
            </p>
          )}
          {factList}
          <p className="text-small text-ash">{PUBLISH_PRIVACY_NOTE}</p>
          <div className="flex flex-wrap gap-2">
            <StickerButton
              icon={<RefreshCw strokeWidth={1.75} />}
              variant={stale || factsChanged ? 'primary' : 'secondary'}
              disabled={working || !(stale || factsChanged)}
              disabledReason="The shelf copy is up to date"
              onClick={() => void doPublish(record)}
            >
              Update the shelf copy
            </StickerButton>
            <StickerButton variant="ghost" className="coarse:min-h-11" icon={<Copy strokeWidth={1.75} />} onClick={() => void copy()} disabled={!url} disabledReason="No link yet">
              Copy link
            </StickerButton>
            {!confirming && (
              <StickerButton variant="ghost" className="coarse:min-h-11" icon={<Trash2 strokeWidth={1.75} />} onClick={() => setConfirming(true)} disabled={working}>
                Unpublish
              </StickerButton>
            )}
          </div>
          {confirming && (
            <div role="group" aria-label="Confirm unpublish" className="space-y-3 rounded-control border border-blood/50 bg-blood/10 px-3 py-3">
              <p className="text-small text-bone">
                Take {creature.name} off the shelf? Every printed seal for it stops working on other phones.
              </p>
              <div className="flex flex-wrap gap-2">
                <StickerButton variant="danger" icon={<Trash2 strokeWidth={1.75} />} loading={phase.kind === 'unpublishing'} loadingLabel="Taking it down…" onClick={() => void doUnpublish()}>
                  Yes, take it down
                </StickerButton>
                <StickerButton variant="ghost" className="coarse:min-h-11" onClick={() => setConfirming(false)} disabled={phase.kind === 'unpublishing'}>
                  Keep it
                </StickerButton>
              </div>
            </div>
          )}
          <p className="text-small text-ash">Unpublishing deletes the public copy. A phone that already has the page open keeps it until it reloads. The key to unpublish stays on this device.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {phase.kind === 'idle' && phase.vanished && (
            <p className="rounded-control border border-candy/40 bg-candy/10 px-3 py-2 text-small text-bone" role="status">
              <span className="font-mono text-micro font-bold tracking-label text-candy">GONE.</span> The shelf no longer holds this creature, so printed seals will not open it. Publish it again
              to get a new seal.
            </p>
          )}
          <p className="text-small text-ash">
            Put a public copy of {creature.name} on the shelf so any phone that scans the seal can wake it. Until then the seal opens on this device only.
          </p>
          <div className="flex items-center gap-3">
            <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-sticker bg-tomb">
              {cutout ? <img src={cutout} alt={`The cut-out picture of ${product.name} that goes public`} className="max-h-full max-w-full object-contain" /> : <span className="sr-only">Loading the picture</span>}
            </div>
            <p className="min-w-0 text-small text-ash">
              <span className="font-semibold text-bone">{product.name}</span>. This picture goes public, re-encoded without metadata.
            </p>
          </div>
          {factList}
          <p className="text-small text-ash">{PUBLISH_PRIVACY_NOTE}</p>
          <StickerButton icon={<CloudUpload strokeWidth={1.75} />} onClick={() => void doPublish()} disabled={working}>
            Publish to the shelf
          </StickerButton>
        </div>
      )}
    </Panel>
  )
}
