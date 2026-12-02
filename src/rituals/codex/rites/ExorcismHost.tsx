/**
 * ExorcismHost (F39 + F43): mount once per screen, then call requestExorcise(creatureId) from anywhere.
 * Flow: confirm Dialog (Keep it / Send to sleep / Banish forever) -> ritual overlay -> 5 s resurrection window
 * (toastUndo + any in-page Undo via undoExorcise) -> the real write. Nothing is written before the window closes.
 * `onRitualStart` fires at the rite's handover (the scene holds, about 0.7 s before the end) or on Skip, not on the press.
 *
 * The ritual is NOT lazy: its 2D layer, timeline and sound start on the press. Only the heavy 3D stage (three, R3F,
 * postprocessing) is lazy, and it is mounted as soon as the confirm dialog opens, parked off-screen in a container the
 * rite later uses as its void veil, so shaders and the WebGL context are ready by the time the user decides.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import type { Creature } from '@shared/schemas'
import { useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { db } from '@/services/db'
import { sfx } from '@/engine/audio'
import { stopAllSpeech } from '@/engine/voice'
import { RESURRECTION_MS } from '@/engine/possession/exorcise'
import { hasWebGL } from '@/components/creatures/useCreatureImage'
import { useReducedMotion } from '@/state/session'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StickerButton } from '@/components/ui/StickerButton'
import { Sigil } from '@/components/ui/Sigil'
import { toast, toastUndo } from '@/components/ui/Toaster'
import { useArchive } from './archive'
import { exorciseSession, type ExorciseMode, type ExorciseSnapshot } from './exorciseSession'
import { ExorcismRite } from './ExorcismRite'
import { riteLayout, type Viewport } from './riteLayout'
import { createStageBridge, type RiteStageBridge } from './riteStage'

interface RiteState {
  /** creature id whose confirm dialog is open */
  request: string | null
  /** ritual overlay in progress */
  ritual: { creature: Creature; mode: ExorciseMode } | null
}
const useRites = create<RiteState>()(() => ({ request: null, ritual: null }))

// The 3D stage pulls in the FX kit (three, R3F, postprocessing): load it only when an exorcism is requested.
const ExorcismStage3D = lazy(() => import('./ExorcismStage3D'))

/** Where the stage container waits while the dialog is open: out of view, so a compiled stage pauses itself. */
const PARKED = 'translate3d(-120vw, 0, 0)'

/**
 * The stage container (also the rite's void veil) and its bridge, alive from the moment the confirm dialog opens until
 * the ritual ends. The container is created invisible and un-parked by the rite on press; once the 3D stage has compiled
 * it parks itself off-screen until then (a parked WebGL stage stops rendering, so waiting in the dialog costs nothing).
 */
function useRiteStage(active: boolean): { stage: RiteStageBridge | null; abandoned: boolean } {
  const [stage, setStage] = useState<RiteStageBridge | null>(null)
  const [abandoned, setAbandoned] = useState(false)
  useLayoutEffect(() => {
    if (!active) return
    const el = document.createElement('div')
    el.className = 'fixed inset-0 z-(--z-cinematic) bg-void'
    el.setAttribute('aria-hidden', 'true')
    el.inert = true // never interactive (R3F's canvas wrapper sets its own pointer-events inline)
    el.dataset.exorcismStage = ''
    el.style.opacity = '0'
    el.style.pointerEvents = 'none'
    document.body.appendChild(el)
    const bridge = createStageBridge(el)
    const off = bridge.whenCompiled(() => {
      if (!el.dataset.live) el.style.transform = PARKED
    })
    const offAbandon = bridge.onAbandon(() => setAbandoned(true))
    setAbandoned(false)
    setStage(bridge)
    return () => {
      off()
      offAbandon()
      setStage(null)
      bridge.reset()
      el.remove()
    }
  }, [active])
  return { stage, abandoned }
}

/** The stage container's size (the fixed full-screen box the rite and the 3D canvas both fill), kept current on resize. */
function useStageViewport(stage: RiteStageBridge | null): Viewport | null {
  const [vp, setVp] = useState<Viewport | null>(null)
  useLayoutEffect(() => {
    if (!stage) return
    const read = () => {
      const r = stage.el.getBoundingClientRect()
      const width = Math.round(r.width) || window.innerWidth
      const height = Math.round(r.height) || window.innerHeight
      setVp((p) => (p && p.width === width && p.height === height ? p : { width, height }))
    }
    read()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read)
      return () => window.removeEventListener('resize', read)
    }
    const ro = new ResizeObserver(read)
    ro.observe(stage.el)
    return () => ro.disconnect()
  }, [stage])
  return stage ? vp : null
}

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
  const reduced = useReducedMotion()
  const [webgl] = useState(hasWebGL)
  // the creature the stage is for: the one in the confirm dialog, then the one in the rite
  const subject = ritual?.creature ?? reqCreature
  const subjectProduct = subject ? (products[subject.productId] ?? null) : null
  const { stage, abandoned } = useRiteStage(Boolean(request || ritual))
  const viewport = useStageViewport(stage)
  const cutW = subjectProduct?.cutoutSize.w
  const cutH = subjectProduct?.cutoutSize.h
  const layout = useMemo(() => (viewport ? riteLayout(cutW && cutH ? { w: cutW, h: cutH } : null, viewport) : null), [viewport, cutW, cutH])
  const pageLeft = useRef<string | null>(null)
  const cb = useRef({ onRitualStart, onWindowOpen, onResurrected, onCommitted })
  cb.current = { onRitualStart, onWindowOpen, onResurrected, onCommitted }

  // A request for a creature that no longer exists closes itself.
  useEffect(() => {
    if (request && useCrypt.getState().ready && !reqCreature) useRites.setState({ request: null })
  }, [request, reqCreature])

  // The rite's only control (Skip) holds focus and unmounts with it; the page behind has already let go of the creature (the
  // detail view closed at the handover), so without this keyboard focus would drop to <body>. Hand it to the main region.
  const hadRitual = useRef(false)
  useEffect(() => {
    if (ritual) {
      hadRitual.current = true
      return
    }
    if (!hadRitual.current) return
    hadRitual.current = false
    const a = document.activeElement
    if (!a || a === document.body) document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true })
  }, [ritual])

  const confirm = (creature: Creature, mode: ExorciseMode) => {
    performance.mark('exorcism:confirm')
    stopAllSpeech() // the creature stops talking the moment the rite begins
    bumpPossession('exorcise')
    pageLeft.current = null
    useRites.setState({ request: null, ritual: { creature, mode } })
  }

  // The page behind the veil changes (detail view closes, the shelf mounts) while the scene holds its breath at the
  // handover, never at the press: mounting a shelf of living thumbnails costs hundreds of ms and would freeze the salt pour.
  const leavePage = (creature: Creature) => {
    if (pageLeft.current === creature.id) return
    pageLeft.current = creature.id
    cb.current.onRitualStart?.(creature.id)
  }

  const openWindow = (creature: Creature, mode: ExorciseMode) => {
    // Runs at most once per ritual: Skip and the rite's own onDone share this path.
    const current = useRites.getState().ritual
    if (!current || current.creature.id !== creature.id) return
    leavePage(creature) // Skip before the handover: the page still has to let go of the creature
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
      {stage && layout && webgl && !reduced && !abandoned && subject && subjectProduct && (
        // the 3D stage joins the rite when it has drawn real frames; warm while the confirm dialog is still open
        <>
          {createPortal(
            <Suspense fallback={null}>
              <ExorcismStage3D bridge={stage} layout={layout} creatureId={subject.id} mode={ritual?.mode ?? 'sleep'} />
            </Suspense>,
            stage.el,
          )}
        </>
      )}
      {ritual && stage && layout && (
        <ExorcismRite
          key={ritual.creature.id}
          creature={ritual.creature}
          product={products[ritual.creature.productId] ?? null}
          mode={ritual.mode}
          layout={layout}
          stage={stage}
          onHandover={() => leavePage(ritual.creature)}
          onDone={() => openWindow(ritual.creature, ritual.mode)}
        />
      )}
    </>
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
