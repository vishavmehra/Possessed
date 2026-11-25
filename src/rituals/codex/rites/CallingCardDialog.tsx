/**
 * Haunted Calling Card dialog (F48): prints the creature's collectible card as a PNG (Feed 4:5 or Story 9:16)
 * with a QR to its shopper page, then Download / Copy / Share. Local only: no network request is made.
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Copy, Download, Share2 } from 'lucide-react'
import { motion } from 'motion/react'
import type { Creature, Product } from '@shared/schemas'
import { useSfx } from '@/engine/audio'
import { useReducedMotion } from '@/state/session'
import { Chip } from '@/components/ui/Chip'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorState } from '@/components/ui/ErrorState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { duration, ease } from '@/styles/motion'
import { CARD_SIZES, CARD_STEPS, cardFileName, isLoopbackOrigin, type CallingCardResult, type CardSize } from './callingCard'

export interface CallingCardDialogProps {
  creature: Creature
  product: Product
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where focus goes when the dialog closes (the Calling card button). Empty ref: Radix default. */
  returnFocusRef?: RefObject<HTMLElement | null>
}

/** Public origin for QR links: VITE_PUBLIC_ORIGIN (non-secret) in production, else this page's origin. */
export const cardOrigin = (): string => (import.meta.env.VITE_PUBLIC_ORIGIN as string | undefined) || location.origin

type Status = { kind: 'rendering'; step: number } | { kind: 'ready'; result: CallingCardResult; src: string } | { kind: 'error'; message: string }

const canCopy = () => typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write)

export function CallingCardDialog({ creature, product, open, onOpenChange, returnFocusRef }: CallingCardDialogProps) {
  const [size, setSize] = useState<CardSize>('feed')
  const [status, setStatus] = useState<Status>({ kind: 'rendering', step: 0 })
  const [attempt, setAttempt] = useState(0)
  const play = useSfx()
  const reduced = useReducedMotion()
  const announced = useRef(false)
  const origin = cardOrigin()
  const file = cardFileName(creature.name)

  useEffect(() => {
    if (!open) {
      announced.current = false
      return
    }
    let live = true
    let src: string | null = null
    setStatus({ kind: 'rendering', step: 0 })
    import('./renderCallingCard')
      .then(({ renderCallingCard }) => renderCallingCard({ creature, product, size, origin, onStep: (step) => live && setStatus({ kind: 'rendering', step }) }))
      .then((result) => {
        if (!live) return
        src = URL.createObjectURL(result.blob)
        setStatus({ kind: 'ready', result, src })
        play('cardFlip', { intensity: 0.6 })
        if (!announced.current) {
          // no toast here: the preview in the dialog is the confirmation (a toast would also cover the sticky Download bar)
          announced.current = true
          play('successChime', { delaySec: 0.2, intensity: 0.5 })
        }
      })
      .catch((e: unknown) => {
        if (!live) return
        play('uiError')
        setStatus({ kind: 'error', message: e instanceof Error ? e.message : 'The renderer stopped.' })
      })
    return () => {
      live = false
      if (src) URL.revokeObjectURL(src)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, size, creature.id, creature.updatedAt, product.id, attempt])

  const ready = status.kind === 'ready' ? status : null
  const pngFile = () => (ready ? new File([ready.result.blob], file, { type: 'image/png' }) : null)
  const shareable = (() => {
    const f = pngFile()
    try {
      return Boolean(f && navigator.canShare?.({ files: [f] }))
    } catch {
      return false
    }
  })()

  const download = () => {
    if (!ready) return
    const a = document.createElement('a')
    a.href = ready.src
    a.download = file
    document.body.append(a)
    a.click()
    a.remove()
  }
  const copy = async () => {
    if (!ready) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': ready.result.blob })])
      toast.success('Card copied.')
    } catch {
      toast('Copy was blocked by the browser. Use Download.')
    }
  }
  const share = async () => {
    const f = pngFile()
    if (!f) return
    try {
      await navigator.share({ files: [f], title: `${creature.name}, a Possessed calling card` })
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast('Sharing was blocked. Use Download.')
    }
  }

  const { w, h } = CARD_SIZES[size]
  const demo = creature.isDemo || product.isDemo
  const alt = ready
    ? `Calling card for ${creature.name}, from ${product.name}. ${ready.result.manifest
        .filter((b) => !b.key.startsWith('stat.') || b.key.endsWith('.value'))
        .map((b) => b.text)
        .join(' ')}. QR code to ${ready.result.url}.`
    : ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-4xl gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,320px)] md:items-start"
        onCloseAutoFocus={(e) => {
          const back = returnFocusRef?.current
          if (!back?.isConnected) return // nothing to return to: let Radix decide
          e.preventDefault()
          back.focus({ preventScroll: true })
        }}
      >
        <DialogHeader className="md:col-span-2">
          <DialogTitle>Calling card</DialogTitle>
          <DialogDescription>{creature.name} as a collectible PNG, with a QR to its shopper page. Printed on this device.</DialogDescription>
        </DialogHeader>

        <div className="grid place-items-center rounded-panel border border-slab bg-void/70 p-3 shadow-[inset_0_2px_14px_rgb(0_0_0/0.55)]">
          <div className="relative grid w-full place-items-center" style={{ aspectRatio: `${w} / ${h}`, maxHeight: 'min(58dvh, 900px)' }}>
            {status.kind === 'rendering' && (
              <RitualLoader label="Printing the card" steps={[...CARD_STEPS]} activeStep={status.step} size="sm" />
            )}
            {status.kind === 'error' && (
              <ErrorState
                title="The card would not print"
                whatFailed={status.message}
                dataSafe="Nothing was changed."
                onRetry={() => setAttempt((n) => n + 1)}
              />
            )}
            {ready && reduced && <img src={ready.src} alt={alt} className="h-full max-h-[58dvh] w-auto rounded-[14px] object-contain" />}
            {ready && !reduced && (
              <motion.img
                key={ready.src}
                src={ready.src}
                alt={alt}
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: duration.panel, ease: ease.out }}
                className="h-full max-h-[58dvh] w-auto rounded-[14px] object-contain"
              />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span id="card-size-label" className="font-mono text-label uppercase tracking-label text-ash">
              Size
            </span>
            <ToggleGroup type="single" value={size} onValueChange={(v) => v && setSize(v as CardSize)} aria-labelledby="card-size-label">
              {(Object.keys(CARD_SIZES) as CardSize[]).map((k) => (
                <ToggleGroupItem key={k} value={k} className="min-h-11">
                  {CARD_SIZES[k].label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="font-mono text-micro uppercase text-dust tabular-nums">
              {w} × {h} PNG
            </span>
          </div>

          <div className="flex flex-col gap-2 text-small text-ash">
            {ready?.result.flatArt && (
              <p className="flex flex-wrap items-center gap-2">
                <Chip tone="candy" size="sm">
                  Flat art
                </Chip>
                The 3D face renderer is unavailable, so the card uses the plain cutout.
              </p>
            )}
            <p>{demo ? 'Demo creatures exist in every copy of the app.' : 'This QR opens the creature on this device. It cannot open on another phone until the creature is published.'}</p>
            {isLoopbackOrigin(origin) && <p className="text-candy">This link points at your computer and will not open on a phone.</p>}
            {ready && <p className="font-mono text-micro break-all text-dust">{ready.result.url}</p>}
          </div>

          <div className="sticky -bottom-6 -mx-6 flex flex-col gap-3 border-t border-slab bg-crypt px-6 pt-3 pb-6 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
            <StickerButton
              icon={<Download className="size-4" strokeWidth={1.75} />}
              onClick={download}
              disabled={!ready}
              disabledReason={ready ? undefined : 'The card is still printing'}
              block
            >
              Download PNG
            </StickerButton>
            <div className="grid grid-cols-2 gap-3">
              <StickerButton
                variant="secondary"
                icon={<Copy className="size-4" strokeWidth={1.75} />}
                onClick={() => void copy()}
                disabled={!ready || !canCopy()}
                disabledReason={!canCopy() ? 'This browser cannot copy images' : !ready ? 'The card is still printing' : undefined}
              >
                Copy
              </StickerButton>
              <StickerButton
                variant="secondary"
                icon={<Share2 className="size-4" strokeWidth={1.75} />}
                onClick={() => void share()}
                disabled={!shareable}
                disabledReason={!shareable ? (ready ? 'This browser cannot share files' : 'The card is still printing') : undefined}
              >
                Share
              </StickerButton>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
