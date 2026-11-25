/**
 * /summon (F01-F07, F10, F47): photograph or upload a product, isolate it with the real vision pipeline, let the
 * spirit read the product-only crop, set the face, and give it a body. See docs/_screens/summon.md.
 * Layout (DESIGN_DIRECTION §3): controls | STAGE | specimen label on desktop; stage first on tablet/mobile.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useBlocker, useSearchParams } from 'react-router'
import { useAmbience } from '@/engine/audio'
import { useReducedMotion } from '@/state/session'
import type { EctoHandle, FxHandle } from '@/components/fx3d'
import { StickerButton } from '@/components/ui/StickerButton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { useSummon } from './state/useSummon'
import { hasUnsavedWork } from './state/machine'
import { SummonStage } from './components/SummonStage'
import { StageButtons, StageStatus } from './components/StageActions'
import { ControlsPanel } from './components/ControlsPanel'
import { SpecimenLabel } from './components/SpecimenLabel'
import { copy } from './lib/copy'

const LATE = new Set(['lifting', 'specimen', 'saving'])

export default function SummonPage() {
  const ctl = useSummon()
  const { state, actions } = ctl
  useAmbience('lab')

  const fileRef = useRef<HTMLInputElement>(null)
  const pickFile = useCallback(() => fileRef.current?.click(), [])
  const fx = { circle: useRef<FxHandle | null>(null), puff: useRef<FxHandle | null>(null), ecto: useRef<EctoHandle | null>(null) }
  const skipRef = useRef<() => void>(() => {})
  const [showOriginal, setShowOriginal] = useState(false)
  useEffect(() => {
    if (state.phase !== 'refine') setShowOriginal(false)
  }, [state.phase])

  /* deep link: ?example=sauce-boss (or 1) lays the example photo on the table, same as the button */
  const [params] = useSearchParams()
  const exampleParam = params.get('example')
  const loadExample = actions.loadExample
  useEffect(() => {
    if (exampleParam) void loadExample(exampleParam === '1' ? undefined : exampleParam)
  }, [exampleParam, loadExample])

  /* keyboard: Esc closes the camera, Ctrl/Cmd+Z undoes a tap (never while typing) */
  const stateRef = useRef(state)
  stateRef.current = state
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const s = stateRef.current
      if (e.key === 'Escape' && s.phase === 'camera') actions.closeCamera()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && (s.phase === 'refine' || s.phase === 'select') && s.prompts.length) {
        e.preventDefault()
        actions.undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [actions])

  /* mobile: keep the stage in view when the photo lands, the specimen lifts and when it wakes */
  const reduced = useReducedMotion()
  useEffect(() => {
    if (!['review', 'lifting', 'specimen'].includes(state.phase) || !window.matchMedia('(max-width: 767px)').matches) return
    document.getElementById('summon-stage')?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  }, [state.phase, reduced])

  /* focus: when a phase change removes the focused control, land on the new phase's primary action.
     Keyed on a real phase CHANGE, so page load and the StrictMode double effect never steal focus. */
  const prevPhase = useRef(state.phase)
  useEffect(() => {
    if (prevPhase.current === state.phase) return
    prevPhase.current = state.phase
    const a = document.activeElement
    if (a && a !== document.body && document.contains(a)) return
    document.getElementById('summon-actions')?.querySelector<HTMLElement>('[data-variant="primary"]')?.focus({ preventScroll: true })
  }, [state.phase])

  /* leave guard: a photo on the table that has not been saved */
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      hasUnsavedWork(stateRef.current) && !ctl.savedRef.current && currentLocation.pathname !== nextLocation.pathname,
  )

  const late = LATE.has(state.phase)
  return (
    <div
      className={cn(
        // mobile: one flex column (so the action bar can stick above the dock); md/lg: named grid areas
        'mx-auto flex w-full max-w-[1720px] flex-col gap-5 px-(--gutter) pt-4 md:grid md:grid-cols-2 md:gap-6 md:pb-10',
        "md:[grid-template-areas:'stage_stage'_'info_info'_'buttons_buttons'_'controls_label']",
        // the stage takes at least half the content width at 1440 (M8); the side columns are capped
        'lg:grid-cols-[minmax(224px,256px)_minmax(0,1fr)_minmax(260px,300px)] lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-8 lg:gap-y-4',
        "lg:[grid-template-areas:'controls_stage_label'_'controls_info_label'_'controls_buttons_label'_'controls_._label']",
        // an isolation error card is tall: keep the recovery action directly under the stage, above the fold
        state.error?.where === 'isolate' &&
          "md:[grid-template-areas:'stage_stage'_'buttons_buttons'_'info_info'_'controls_label'] lg:[grid-template-areas:'controls_stage_label'_'controls_buttons_label'_'controls_info_label'_'controls_._label']",
      )}
    >
      <input
        ref={fileRef}
        type="file"
        aria-label={copy.uploadLabel}
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) void actions.loadFile(files[0]!, files.length - 1)
        }}
      />

      {/* mobile: a compact title above the stage (md+ shows the one in the controls column; only one h1 is ever displayed) */}
      <h1 className="order-0 font-display text-title text-bone md:hidden">{copy.title}</h1>
      <SummonStage
        ctl={ctl}
        fx={fx}
        showOriginal={showOriginal}
        skipRef={skipRef}
        onPickFile={pickFile}
        className={cn(
          'order-1 min-h-[340px] scroll-mt-[calc(var(--shell-inset-top)+0.5rem)] [grid-area:stage] md:h-[56dvh] lg:h-[clamp(440px,calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-10.5rem),960px)]',
          state.phase === 'intro' ? 'h-[40dvh]' : 'h-[55dvh]',
        )}
      />
      {/* DOM order = tab order: the stage, then its status and actions, then the side columns (M6) */}
      <StageStatus ctl={ctl} showOriginal={showOriginal} setShowOriginal={setShowOriginal} skipRef={skipRef} onPickFile={pickFile} className="order-2 [grid-area:info]" />
      <StageButtons ctl={ctl} skipRef={skipRef} onPickFile={pickFile} showOriginal={showOriginal} setShowOriginal={setShowOriginal} className={cn('[grid-area:buttons]', state.phase === 'intro' ? 'order-3' : 'order-6')} />
      <ControlsPanel ctl={ctl} onPickFile={pickFile} className={cn('order-4 [grid-area:controls] lg:pt-6', late && 'max-md:hidden')} />
      <aside
        aria-label={copy.label.annotation}
        className={cn(
          'order-5 [grid-area:label] lg:max-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-2rem)] lg:overflow-y-auto lg:px-1 lg:pt-6',
          !state.result && !late && 'max-md:hidden',
        )}
      >
        <SpecimenLabel ctl={ctl} />
      </aside>

      <p aria-live="polite" className="sr-only">
        {ctl.announcement}
      </p>

      <Dialog open={blocker.state === 'blocked'} onOpenChange={(o) => !o && blocker.state === 'blocked' && blocker.reset()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copy.leaveTitle}</DialogTitle>
            <DialogDescription>{copy.leaveBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <StickerButton variant="ghost" onClick={() => blocker.state === 'blocked' && blocker.proceed()}>
              {copy.leave}
            </StickerButton>
            <StickerButton variant="primary" onClick={() => blocker.state === 'blocked' && blocker.reset()}>
              {copy.stay}
            </StickerButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
