/**
 * Hold It Up (feature 110): Haunt through a laptop webcam. The guide caption comes from the engine's pure state
 * machine (stepHoldUpGuide) fed by the real session phase and a measured glare value from the raw video.
 * The "hold this up" card shows the exact artwork the tracker learned (label kit or package photo) and, for a kit
 * the server hosts, a QR that opens the label on a phone so the phone screen becomes the target.
 */
import { useEffect, useRef, useState } from 'react'
import { Check, Download, Smartphone } from 'lucide-react'
import type { Product } from '@shared/schemas'
import { HOLD_UP_GUIDE_MESSAGES, initialHoldUpGuide, stepHoldUpGuide, type HoldUpGuide } from '@/engine/ar/camera'
import { QR_PALETTES, generateQr } from '@/engine/ar/qr'
import type { ArSessionState, TrackPhase } from '@/engine/ar/types'
import { useImageUrl } from '@/services/images'
import { cn } from '@/lib/utils'
import { originScope } from './lib'
import type { LabelKit } from './target'

const phaseOf = (s: ArSessionState): TrackPhase => (s === 'tracking' ? 'tracking' : s === 'lost' ? 'lost' : s === 'searching' ? 'searching' : 'idle')

/** Steps the guide a few times a second while active. `onGlare` goes to ArStage. */
export function useHoldUpGuide(active: boolean, state: ArSessionState) {
  const [guide, setGuide] = useState<HoldUpGuide>('show-label')
  const machine = useRef(initialHoldUpGuide())
  const glare = useRef<number | null>(null)
  const phase = useRef<TrackPhase>(phaseOf(state))
  phase.current = phaseOf(state)
  if (phase.current === 'tracking') glare.current = null

  useEffect(() => {
    if (!active) {
      machine.current = initialHoldUpGuide()
      glare.current = null
      setGuide('show-label')
      return
    }
    const tick = () => {
      // targetSize: the session does not expose the tracked pose yet (request to the AR owner), so 'too-far' cannot fire
      machine.current = stepHoldUpGuide(machine.current, { now: performance.now(), phase: phase.current, targetSize: null, glare: glare.current })
      setGuide(machine.current.guide)
    }
    tick()
    const id = window.setInterval(tick, 150)
    return () => window.clearInterval(id)
  }, [active])

  return { guide, onGlare: (g: number) => (glare.current = g) }
}

export function holdUpMessage(guide: HoldUpGuide, subject: 'label' | 'package', product: Product): string {
  if (guide === 'show-label' && subject === 'package') return `Hold the ${product.name} package up to the camera, label facing it.`
  return HOLD_UP_GUIDE_MESSAGES[guide]
}

/** Dashed frame where the label should go. Static (no animation), so reduced motion needs no variant. */
export function HoldUpFrame({ aspect, guide }: { aspect: number; guide: HoldUpGuide }) {
  // on a wide stage the frame shifts left so the 'hold this up' card never covers it
  if (guide === 'locked') return null
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center p-[12%] @2xl:pr-[calc(12%+12rem)]">
      <div
        className={cn('max-h-full max-w-full rounded-sticker border-[3px] border-dashed', guide === 'glare' ? 'border-candy/80' : 'border-bone/60')}
        style={{ aspectRatio: String(aspect > 0 ? aspect : 0.7), height: '100%' }}
      />
    </div>
  )
}

/** Caption over the stage: words first, colour second (check icon when locked, candy for glare). */
export function HoldUpCaption({ guide, text }: { guide: HoldUpGuide; text: string }) {
  return (
    <p
      aria-live="polite"
      data-hold-up={guide}
      className={cn(
        'flex items-start gap-2 rounded-control border bg-void/90 px-3 py-2 text-small text-bone',
        guide === 'locked' ? 'border-ecto/70' : guide === 'glare' || guide === 'too-far' ? 'border-candy/70' : 'border-bone/25',
      )}
    >
      {guide === 'locked' && <Check aria-hidden size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-ecto" />}
      {text}
    </p>
  )
}

/**
 * What to hold up. A served kit (a same-origin URL) gets a QR so a phone can open it; a kit baked on this device
 * lives only here, so it offers a download to print instead. The QR only helps on a public address.
 */
export function HoldUpCard({ kit, product, className }: { kit: LabelKit | null; product: Product; className?: string }) {
  const kitUrl = useImageUrl(kit?.png)
  const photoUrl = useImageUrl(kit ? null : (product.original ?? product.cutout))
  const src = kit ? kitUrl : photoUrl
  const servedPath = kit?.png.kind === 'url' ? kit.png.url : null
  const absolute = servedPath ? new URL(servedPath, location.origin).href : null
  const [qr, setQr] = useState<string | null>(null)
  const scope = originScope(location.origin)

  useEffect(() => {
    if (!absolute) return setQr(null)
    let live = true
    generateQr(absolute, { colors: QR_PALETTES['void-on-bone'], ecc: 'M', pngWidth: 256 })
      .then((r) => live && setQr(r.pngDataUrl))
      .catch(() => live && setQr(null))
    return () => {
      live = false
    }
  }, [absolute])

  return (
    <div className={cn('w-48 space-y-2 rounded-panel font-sans border-2 border-slab bg-crypt/95 p-3 shadow-lift', className)} data-hold-up-card={kit ? 'label' : 'package'}>
      <p className="font-mono text-micro uppercase tracking-label text-ash">Hold this up</p>
      <div className="overflow-hidden rounded-stamp border-2 border-ink bg-bone">
        {src ? (
          <img src={src} alt={kit ? `The haunted label for ${product.name}` : `The ${product.name} package the tracker learned`} className="block max-h-40 w-full object-contain" />
        ) : (
          <div className="h-24" />
        )}
      </div>
      {kit && qr && (
        <div className="space-y-1.5">
          <img src={qr} alt={`QR code that opens the label at ${absolute}`} className="size-20 rounded-stamp border border-ink bg-bone" />
          <p className="text-small leading-snug text-bone/85">
            <Smartphone aria-hidden size={12} strokeWidth={1.75} className="mr-1 inline" />
            Scan to open the label on your phone, then turn the screen to the webcam.
            {scope !== 'public' && <span className="block text-candy">Only works on a public address.</span>}
          </p>
        </div>
      )}
      {kit && !servedPath && kitUrl && (
        <a href={kitUrl} download={`${product.id}-label-${kit.size}.png`} className="inline-flex min-h-11 items-center gap-1.5 text-small text-bone underline underline-offset-4">
          <Download aria-hidden size={14} strokeWidth={1.75} />
          Download it to print
        </a>
      )}
      <p className="text-small leading-snug text-ash">The picture is not mirrored: move the label the way the screen shows.</p>
    </div>
  )
}
