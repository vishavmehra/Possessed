/**
 * ExorcismHost (F39 + F43): mount once per screen, then call requestExorcise(creatureId) from anywhere.
 * Flow: confirm Dialog (Keep it / Send to sleep / Banish forever) -> ritual overlay -> 5 s resurrection window
 * (toastUndo + any in-page Undo via undoExorcise) -> the real write. Nothing is written before the window closes.
 */
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import type { Creature, Product } from '@shared/schemas'
import { useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { db } from '@/services/db'
import { useImageUrl } from '@/services/images'
import { sfx } from '@/engine/audio'
import { stopAllSpeech } from '@/engine/voice'
import { RESURRECTION_MS } from '@/engine/possession/exorcise'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StickerButton } from '@/components/ui/StickerButton'
import { Sigil } from '@/components/ui/Sigil'
import { toast, toastUndo } from '@/components/ui/Toaster'
import { useArchive } from './archive'
import { exorciseSession, type ExorciseMode, type ExorciseSnapshot } from './exorciseSession'

interface RiteState {
  /** creature id whose confirm dialog is open */
  request: string | null
  /** ritual overlay in progress */
  ritual: { creature: Creature; mode: ExorciseMode } | null
}
const useRites = create<RiteState>()(() => ({ request: null, ritual: null }))

// The ritual pulls in the 3D FX kit (three, R3F, postprocessing): load it only when an exorcism starts.
const ExorcismRite = lazy(() => import('./ExorcismRite').then((m) => ({ default: m.ExorcismRite })))

export const useExorciseSession = (): ExorciseSnapshot => useSyncExternalStore(exorciseSession.subscribe, exorciseSession.get)

/** true while a ritual or a resurrection window is running (only one at a time). */
export function useExorciseBusy(): boolean {
  const ritual = useRites((s) => s.ritual)
  const phase = useExorciseSession().state.phase
  return Boolean(ritual) || phase !== 'idle'
}

/** The element that had focus when the confirm dialog opened (restored when the dialog is dismissed). */
let returnFocusTo: HTMLElement | null = null

/** Open the Exorcise confirm dialog for a creature. Returns false while another exorcism is running. */
export function requestExorcise(creatureId: string): boolean {
  if (useRites.getState().ritual || exorciseSession.get().state.phase !== 'idle') {
    toast('Finish the current exorcism first.')
    return false
  }
  // remember what had focus so Cancel / Escape / "Keep it" can put it back
  returnFocusTo = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
  useRites.setState({ request: creatureId })
  return true
}

let undoToast: string | number | null = null

/** The ONE undo path (toast action and in-page buttons both call it). */
export function undoExorcise(): 'resurrected' | 'too-late' | 'idle' {
  const r = exorciseSession.undo()
  if (r === 'too-late') toast('Too late. It is gone.')
  return r
}

export interface ExorcismHostProps {
  /** the ritual is starting: stop showing the creature (e.g. close its detail view) */
  onRitualStart?: (id: string) => void
  /** the window is open (the creature has vanished but can still come back) */
  onWindowOpen?: (id: string) => void
  onResurrected?: (id: string) => void
  onCommitted?: (id: string, mode: ExorciseMode) => void
}

export function ExorcismHost({ onRitualStart, onWindowOpen, onResurrected, onCommitted }: ExorcismHostProps) {
  const request = useRites((s) => s.request)
  const ritual = useRites((s) => s.ritual)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const reqCreature = request ? (creatures.find((c) => c.id === request) ?? null) : null
  const cb = useRef({ onRitualStart, onWindowOpen, onResurrected, onCommitted })
  cb.current = { onRitualStart, onWindowOpen, onResurrected, onCommitted }

  // A request for a creature that no longer exists closes itself.
  useEffect(() => {
    if (request && useCrypt.getState().ready && !reqCreature) useRites.setState({ request: null })
  }, [request, reqCreature])

  // Warm the ritual chunk (three, R3F, postprocessing) while the confirm dialog is open, so the rite starts without a lead-in.
  useEffect(() => {
    if (request) void import('./ExorcismRite').catch(() => undefined)
  }, [request])

  const confirm = (creature: Creature, mode: ExorciseMode) => {
    stopAllSpeech() // the creature stops talking the moment the rite begins
    bumpPossession('exorcise')
    useRites.setState({ request: null, ritual: { creature, mode } })
    cb.current.onRitualStart?.(creature.id)
  }

  const openWindow = (creature: Creature, mode: ExorciseMode) => {
    // Runs at most once per ritual: Skip before the rite chunk loaded and the rite's own onDone share this path.
    const current = useRites.getState().ritual
    if (!current || current.creature.id !== creature.id) return
    useRites.setState({ ritual: null })
    const { id, name, isDemo } = creature
    const started = exorciseSession.begin({
      id,
      mode,
      name,
      commit: mode === 'sleep' ? () => useArchive.getState().archive(id) : () => useCrypt.getState().removeCreature(id),
      onCommitted: () => {
        if (undoToast != null) toast.dismiss(undoToast)
        if (mode === 'sleep') toast.success('Sent to sleep. Find it under Archived.')
        else
          toast(`${name} is gone for good.`, {
            description: isDemo ? 'Demo specimens come back when the page reloads.' : 'Its product photo stays in this browser until you clear site data.',
          })
        cb.current.onCommitted?.(id, mode)
      },
      onFailed: () => {
        if (undoToast != null) toast.dismiss(undoToast)
        sfx.play('uiError')
        toast.error(mode === 'sleep' ? `${name} would not go to sleep. Nothing changed.` : `The banishment failed. ${name} is still here.`)
        cb.current.onResurrected?.(id)
      },
      onResurrected: () => {
        if (undoToast != null) toast.dismiss(undoToast)
        sfx.play('eyeOpen')
        sfx.play('successChime', { delaySec: 0.25, intensity: 0.6 })
        toast.success(`${name} is back.`)
        cb.current.onResurrected?.(id)
      },
    })
    if (!started) return
    undoToast = toastUndo(mode === 'sleep' ? `${name} is drifting off.` : `${name} is gone.`, () => void undoExorcise(), {
      duration: RESURRECTION_MS,
      description: 'You have 5 seconds to bring it back.',
    })
    cb.current.onWindowOpen?.(id)
  }

  return (
    <>
      {reqCreature && (
        <ExorciseDialog creature={reqCreature} onCancel={() => useRites.setState({ request: null })} onConfirm={(mode) => confirm(reqCreature, mode)} />
      )}
      {ritual && (
        <Suspense fallback={<RiteLoading name={ritual.creature.name} product={products[ritual.creature.productId] ?? null} mode={ritual.mode} onSkip={() => openWindow(ritual.creature, ritual.mode)} />}>
          <ExorcismRite
            key={ritual.creature.id}
            creature={ritual.creature}
            product={products[ritual.creature.productId] ?? null}
            mode={ritual.mode}
            onDone={() => openWindow(ritual.creature, ritual.mode)}
          />
        </Suspense>
      )}
    </>
  )
}

/**
 * Shown while the ritual chunk (three, R3F, postprocessing) loads: a labelled opaque dialog with the salt ring, the
 * creature's cutout and a working Skip (Escape too), so the ritual is never a dim empty veil and never un-skippable.
 * Portaled to the body: a transform on <main> (the possession shake) would otherwise re-parent its fixed layout.
 */
function RiteLoading({ name, product, mode, onSkip }: { name: string; product: Product | null; mode: ExorciseMode; onSkip: () => void }) {
  const cutoutSrc = useImageUrl(product?.cutout)
  const skipRef = useRef<HTMLButtonElement>(null)
  const latest = useRef(onSkip)
  latest.current = onSkip
  useEffect(() => {
    skipRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        latest.current()
      } else if (e.key === 'Tab') {
        e.preventDefault() // the only control is Skip
        skipRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Exorcism of ${name}`} className="fixed inset-0 z-(--z-cinematic) bg-void" data-exorcism-rite-loading>
      <div className="absolute inset-x-0 top-[8dvh] grid place-items-center" aria-hidden>
        <div className="relative grid aspect-square w-[min(78vw,52dvh)] place-items-center">
          <svg viewBox="0 0 200 200" className="absolute inset-0 size-full">
            <circle cx="100" cy="100" r="94" fill="none" stroke={mode === 'banish' ? 'var(--color-blood)' : 'var(--color-violet)'} strokeOpacity="0.2" strokeWidth="8" />
            <circle cx="100" cy="100" r="88" fill="none" stroke="var(--color-bone)" strokeOpacity="0.6" strokeWidth="3" strokeDasharray="0.8 3.2" strokeLinecap="round" />
          </svg>
          {cutoutSrc && <img src={cutoutSrc} alt="" draggable={false} className="relative h-[58%] object-contain" />}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        Salt circle closing.
      </p>
      <div className="fixed right-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] md:right-10">
        <StickerButton ref={skipRef} variant="secondary" onClick={onSkip} sound={false}>
          Skip the ritual
        </StickerButton>
      </div>
    </div>,
    document.body,
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function ExorciseDialog({ creature, onCancel, onConfirm }: { creature: Creature; onCancel: () => void; onConfirm: (mode: ExorciseMode) => void }) {
  const keepRef = useRef<HTMLButtonElement>(null)
  const children = useCrypt((s) => s.creatures.filter((c) => c.parentCreatureIds.includes(creature.id)).length)
  const asleep = useArchive((s) => creature.id in s.map)
  const [reels, setReels] = useState<number | null>(null)
  const { name } = creature
  const confirmed = useRef(false)
  useEffect(() => {
    let live = true
    db.reels
      .toArray()
      .then((rs) => live && setReels(rs.filter((r) => r.creatureIds.includes(creature.id)).length))
      .catch(() => live && setReels(0))
    return () => {
      live = false
    }
  }, [creature.id])

  const deps =
    reels === null
      ? 'Checking what depends on it.'
      : reels + children === 0
        ? 'Nothing else depends on it.'
        : `${plural(reels, 'saved reel', 'saved reels')} and ${plural(children, 'fused creature', 'fused creatures')} lose it.`

  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent
        className="max-w-xl"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          keepRef.current?.focus()
        }}
        onCloseAutoFocus={(e) => {
          // Cancel / Escape / "Keep it": give focus back to what opened the dialog. After a confirm the ritual owns focus.
          e.preventDefault()
          const back = returnFocusTo
          returnFocusTo = null
          if (!confirmed.current && back?.isConnected) back.focus({ preventScroll: true })
        }}
      >
        <DialogHeader>
          <DialogTitle>Exorcise {name}?</DialogTitle>
          <DialogDescription>Nothing happens until you choose.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <section className="grid gap-3 rounded-panel border border-slab bg-tomb/60 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="grid gap-1">
              <h3 className="font-sans text-heading text-bone">Send to sleep</h3>
              <p className="text-small text-ash">
                {asleep ? `${name} is already asleep under Archived.` : `Moves ${name} to Archived. Everything is kept. Wake it any time.`}
              </p>
            </div>
            <StickerButton
              variant="special"
              size="md"
              icon={<Sigil name="crypt" size={18} />}
              onClick={() => {
                confirmed.current = true
                onConfirm('sleep')
              }}
              disabled={asleep}
              disabledReason={asleep ? 'It is already asleep' : undefined}
              sound={false}
            >
              Send to sleep
            </StickerButton>
          </section>

          <section className="grid gap-3 rounded-panel border border-blood/45 bg-tomb/60 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="grid gap-1">
              <h3 className="font-sans text-heading text-bone">Banish forever</h3>
              <p className="text-small text-ash">
                Erases {name}, its voice and settings. {deps} Final after 5 seconds. Stay on this page; closing the tab keeps it.
                {creature.isDemo && ' Demo specimens come back when the page reloads.'}
              </p>
            </div>
            <StickerButton
              variant="danger"
              size="md"
              icon={<Sigil name="exorcise" size={18} />}
              onClick={() => {
                confirmed.current = true
                onConfirm('banish')
              }}
              sound={false}
            >
              Banish forever
            </StickerButton>
          </section>
        </div>

        <div className="flex justify-end">
          <StickerButton ref={keepRef} variant="secondary" onClick={onCancel}>
            Keep it
          </StickerButton>
        </div>
      </DialogContent>
    </Dialog>
  )
}
