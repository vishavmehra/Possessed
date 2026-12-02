/**
 * Brand Pitch Pack dialog (N7): presses one A4 page about this creature for a brand manager (PNG), then
 * Download or Print. Local only: the page is drawn on this device from Dexie and the demo seed, no network request.
 * Honesty notes (unverified facts, demo data, flat art, a QR that cannot open on a phone) come from the engine result.
 */
import { useEffect, useState, type RefObject } from 'react'
import { Download, Printer } from 'lucide-react'
import { motion } from 'motion/react'
import type { Creature, Product } from '@shared/schemas'
import { useSfx } from '@/engine/audio'
import { PITCH_STEPS, pitchFileName } from '@/engine/pitch/pitchPack'
import type { PitchPackResult } from '@/engine/pitch/renderPitchPack'
import { db } from '@/services/db'
import { useReducedMotion } from '@/state/session'
import { Chip } from '@/components/ui/Chip'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorState } from '@/components/ui/ErrorState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { duration, ease } from '@/styles/motion'
import { cardOrigin } from './CallingCardDialog'
import { isLoopbackOrigin } from './callingCard'
import type { PitchStore } from './pitchSources'

export interface PitchPackDialogProps {
  creature: Creature
  product: Product
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where focus goes when the dialog closes (the "Press a pitch pack" button). Empty ref: Radix default. */
  returnFocusRef?: RefObject<HTMLElement | null>
}

type Status = { kind: 'rendering'; step: number } | { kind: 'ready'; result: PitchPackResult; src: string } | { kind: 'error'; message: string }

/** Dexie plus the demo seed, read lazily. */
const dexieStore: PitchStore = {
  fusions: () => db.fusions.toArray(),
  reels: () => db.reels.toArray(),
  blob: async (id) => (await db.blobs.get(id))?.blob ?? null,
  whispers: () => db.whispers.toArray(),
  demoWhispers: () => import('@/data/demoWhispers').then((m) => m.DEMO_WHISPERS),
}

export function PitchPackDialog({ creature, product, open, onOpenChange, returnFocusRef }: PitchPackDialogProps) {
  const [status, setStatus] = useState<Status>({ kind: 'rendering', step: 0 })
  const [attempt, setAttempt] = useState(0)
  const [printing, setPrinting] = useState(false)
  const play = useSfx()
  const reduced = useReducedMotion()
  const origin = cardOrigin()
  const file = pitchFileName(creature.name)
  const demo = creature.isDemo || product.isDemo

  useEffect(() => {
    if (!open) return
    let live = true
    let src: string | null = null
    setStatus({ kind: 'rendering', step: 0 })
    ;(async () => {
      const [{ gatherPitchSources }, { renderPitchPack }] = await Promise.all([import('./pitchSources'), import('@/engine/pitch/renderPitchPack')])
      const g = await gatherPitchSources(creature, product, dexieStore)
      if (!live) return
      const result = await renderPitchPack({
        creature,
        product,
        fusion: g.fusion,
        reelStill: g.reelStill,
        insights: g.insights,
        origin,
        onStep: (step) => live && setStatus({ kind: 'rendering', step }),
      })
      if (!live) return
      if (import.meta.env.DEV && result.problems.length) console.warn('[pitch pack] layout problems with real font metrics', result.problems)
      src = URL.createObjectURL(result.blob)
      setStatus({ kind: 'ready', result, src })
      play('cardFlip', { intensity: 0.6 })
    })().catch((e: unknown) => {
      if (!live) return
      play('uiError')
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : 'The renderer stopped.' })
    })
    return () => {
      live = false
      if (src) URL.revokeObjectURL(src)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, creature.id, creature.updatedAt, product.id, attempt])

  const ready = status.kind === 'ready' ? status : null
  const alt = ready
    ? `Pitch pack for ${creature.name}, from ${product.name}. One A4 page with the creature, its personality, a QR to its shopper page, verified facts and the questions shoppers ask.`
    : ''

  const download = () => {
    if (!ready) return
    const a = document.createElement('a')
    a.href = ready.src
    a.download = file
    document.body.append(a)
    a.click()
    a.remove()
  }
  const print = async () => {
    if (!ready || printing) return
    setPrinting(true)
    try {
      const { printPitchPng } = await import('./pitchPrint')
      await printPitchPng(ready.src, alt)
    } catch {
      toast('Printing was blocked by the browser. Use Download PNG.')
    } finally {
      setPrinting(false)
    }
  }

  const r = ready?.result
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-4xl gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,320px)] md:items-start"
        onCloseAutoFocus={(e) => {
          const back = returnFocusRef?.current
          if (!back?.isConnected) return
          e.preventDefault()
          back.focus({ preventScroll: true })
        }}
      >
        <DialogHeader className="md:col-span-2">
          <DialogTitle className="flex flex-wrap items-center gap-3">
            Pitch pack
            {demo && <DemoTag />}
          </DialogTitle>
          <DialogDescription>
            {creature.name} on one A4 page for a brand manager: what it is, how it talks, a QR to its shopper page, and the questions shoppers ask. Pressed on this device.
          </DialogDescription>
        </DialogHeader>

        <div className="grid place-items-center rounded-panel border border-slab bg-void/70 p-3 shadow-[inset_0_2px_14px_rgb(0_0_0/0.55)]">
          <div className="relative grid w-full place-items-center" style={{ aspectRatio: '1240 / 1754', maxHeight: 'min(62dvh, 900px)' }}>
            {status.kind === 'rendering' && <RitualLoader label="Pressing the pitch pack" steps={[...PITCH_STEPS]} activeStep={status.step} size="sm" />}
            {status.kind === 'error' && (
              <ErrorState
                title="The pitch pack could not be pressed"
                whatFailed={status.message}
                dataSafe="Your creature is still safe."
                onRetry={() => setAttempt((n) => n + 1)}
              />
            )}
            {ready && reduced && <img src={ready.src} alt={alt} className="h-full max-h-[62dvh] w-auto rounded-stamp object-contain" />}
            {ready && !reduced && (
              <motion.img
                key={ready.src}
                src={ready.src}
                alt={alt}
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: duration.panel, ease: ease.out }}
                className="h-full max-h-[62dvh] w-auto rounded-stamp object-contain"
              />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2 text-small text-ash" aria-live="polite">
            <p className="font-mono text-micro uppercase text-dust tabular-nums">{r ? `${r.width} × ${r.height} PNG, A4 at 150 dpi` : 'A4 portrait PNG'}</p>
            <p>Only facts marked verified are printed. Unverified facts stay off the page.</p>
            <p>{demo ? 'Demo creatures exist in every copy of the app, so the page is stamped as a demo specimen.' : 'This QR opens the creature on this device only. Creatures live in this browser, so another phone cannot open it.'}</p>
            {r?.flatArt && (
              <p className="flex flex-wrap items-center gap-2">
                <Chip tone="candy" size="sm">
                  Flat art
                </Chip>
                Drawn without WebGL: plain cutout.
              </p>
            )}
            {r && !r.fontsReady && <p className="text-candy">The brand fonts did not load in time, so the page uses fallback fonts.</p>}
            {r?.reelFailed && <p className="text-candy">Reel still could not be read; it was left out.</p>}
            {r && r.problems.length > 0 && <p className="text-candy">Some text may not fit its box on this device. Check the preview before you print.</p>}
            {isLoopbackOrigin(origin) && <p className="text-candy">This link points at your computer and will not open on a phone.</p>}
            {r && <p className="font-mono text-micro break-all text-dust">{r.url}</p>}
          </div>

          <div className="sticky -bottom-6 -mx-6 flex flex-col gap-3 border-t border-slab bg-crypt px-6 pt-3 pb-6 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
            <StickerButton
              icon={<Download className="size-4" strokeWidth={1.75} />}
              onClick={download}
              disabled={!ready}
              disabledReason={ready ? undefined : 'The page is still being pressed'}
              block
            >
              Download PNG
            </StickerButton>
            <StickerButton
              variant="secondary"
              icon={<Printer className="size-4" strokeWidth={1.75} />}
              onClick={() => void print()}
              loading={printing}
              loadingLabel="Opening print view"
              disabled={!ready}
              disabledReason={ready ? undefined : 'The page is still being pressed'}
              block
            >
              Print
            </StickerButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
