/**
 * Under the stage: the phase's status (hint, error) and its single primary action + secondaries.
 * Mobile: the sticky bar above the dock holds ONLY the primary; secondaries and tools flow above it, so nothing is
 * clipped or hidden behind it. The isolation step list lives on the stage (SummonStage), so this row never jumps.
 */
import type { MutableRefObject, ReactNode } from 'react'
import { Camera, ImageUp, RotateCcw, SwitchCamera, Undo2, Eye, EyeOff, Sparkles, ArrowLeft, FastForward, Check, ScanFace } from 'lucide-react'
import { ScreamButton, type SummonSource } from '@/components/interactions'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { IconButton } from '@/components/ui/IconButton'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { ErrorState } from '@/components/ui/ErrorState'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { bumpPossession } from '@/state/possession'
import { useReducedMotion } from '@/state/session'
import { cn } from '@/lib/utils'
import { MAX_PROMPTS } from '@/engine/vision'
import type { SummonController } from '../state/useSummon'
import { missingStep } from '../state/machine'
import { confirmAnchor, editAnchor, faceOnProduct } from '../lib/draft'
import { copy } from '../lib/copy'

interface ToolsProps {
  ctl: SummonController
  showOriginal: boolean
  setShowOriginal: (v: boolean) => void
}
interface ButtonArgs {
  ctl: SummonController
  skipRef: MutableRefObject<() => void>
  onPickFile: () => void
  reduced: boolean
}

/** status line, errors, the phase's tools and (mobile) its secondary buttons, in the page flow */
export function StageStatus({ ctl, showOriginal, setShowOriginal, skipRef, onPickFile, className }: ToolsProps & { skipRef: MutableRefObject<() => void>; onPickFile: () => void; className?: string }) {
  const reduced = useReducedMotion()
  const { secondary } = ctl.state.phase === 'intro' ? { secondary: null } : phaseButtons({ ctl, skipRef, onPickFile, reduced })
  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      <Status ctl={ctl} />
      {/* mobile: tools + secondaries share one row above the sticky bar; md+: they share the button row (StageButtons) */}
      <div className="flex flex-wrap items-center gap-3 empty:hidden md:hidden">
        <Tools ctl={ctl} showOriginal={showOriginal} setShowOriginal={setShowOriginal} />
        {secondary}
      </div>
    </div>
  )
}

function Tools({ ctl, showOriginal, setShowOriginal, className }: ToolsProps & { className?: string }) {
  const { phase } = ctl.state
  if (phase === 'refine' || phase === 'isolating') return <RefineTools ctl={ctl} showOriginal={showOriginal} setShowOriginal={setShowOriginal} className={className} />
  if (phase === 'specimen' || phase === 'saving') return <FaceTools ctl={ctl} className={className} />
  return null
}

/** the phase's primary (+ secondaries on md+); on mobile a sticky bar above the dock holding only the primary */
export function StageButtons({ ctl, skipRef, onPickFile, showOriginal, setShowOriginal, className }: ToolsProps & { skipRef: MutableRefObject<() => void>; onPickFile: () => void; className?: string }) {
  const reduced = useReducedMotion()
  const intro = ctl.state.phase === 'intro'
  const { secondary, primary } = intro ? { secondary: null, primary: null } : phaseButtons({ ctl, skipRef, onPickFile, reduced })
  return (
    <div
      id="summon-actions"
      className={cn(
        'flex flex-wrap items-center justify-end gap-3',
        !intro &&
          primary &&
          'max-md:sticky max-md:bottom-(--shell-inset-bottom) max-md:z-(--z-hud) max-md:-mx-(--gutter) max-md:border-t max-md:border-slab max-md:bg-void max-md:px-(--gutter) max-md:py-3 max-md:[&>[data-variant=primary]]:flex-1',
        className,
      )}
    >
      {intro ? (
        <IntroButtons ctl={ctl} onPickFile={onPickFile} />
      ) : (
        <>
          <Tools ctl={ctl} showOriginal={showOriginal} setShowOriginal={setShowOriginal} className="mr-auto max-md:hidden" />
          {secondary && <div className="flex flex-wrap items-center gap-3 max-md:hidden">{secondary}</div>}
          {primary}
        </>
      )}
    </div>
  )
}

/* ───────────── status ───────────── */

function Status({ ctl }: { ctl: SummonController }) {
  const { state, actions, notice } = ctl
  const { phase, error } = state
  const anchor = state.draft?.anchorStatus
  const hint =
    phase === 'review'
      ? copy.reviewHint
      : phase === 'select'
        ? copy.selectHint
        : phase === 'isolating'
          ? copy.isolatingHint
          : phase === 'refine'
            ? copy.refineHint
            : phase === 'lifting'
              ? copy.lifting
              : phase === 'specimen'
                ? anchor === 'confirmed'
                  ? copy.awakeHint
                  : anchor === 'suggested'
                    ? copy.previewHint
                    : copy.faceHint
                : null
  const missing = missingStep(state)

  return (
    <div className="flex flex-col gap-3" aria-live="off">
      {phase === 'saving' && <RitualLoader layout="inline" size="sm" label={copy.saving} detail="Stored on this device only" />}
      {ctl.reading && <RitualLoader layout="inline" size="sm" label={copy.reading} />}
      {hint && !error && <p className="max-w-[62ch] text-body text-bone">{hint}</p>}
      {/* the face step is the primary button itself; only list what the button cannot fix */}
      {phase === 'specimen' && missing && missing !== 'face' && anchor === 'confirmed' && (
        <p className="text-small text-ash">
          {copy.beforeLive} {copy.missing[missing].toLowerCase()}.
        </p>
      )}
      {notice && (
        <p role="status" className="text-small text-candy">
          {notice}
        </p>
      )}
      {error && (error.where === 'upload' || error.where === 'camera') && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-control border border-candy/50 bg-candy/10 px-4 py-3">
          <p className="text-small text-bone" data-error-code={error.code}>
            {error.message}
          </p>
          <button
            type="button"
            className="-my-2 min-h-11 shrink-0 font-mono text-micro uppercase tracking-label text-ash underline underline-offset-4 hover:text-bone"
            onClick={actions.dismissError}
          >
            Dismiss
          </button>
        </div>
      )}
      {error?.where === 'isolate' && (
        <div ref={scrollIntoViewOnMobile} className="scroll-mb-28">
          <ErrorState
            title={copy.isolateFailed}
            whatFailed={error.message}
            dataSafe={copy.isolateSafe}
            suggestions={[...(error.code === 'bad-mask:flat-frame' ? copy.flatFrameSuggestions : copy.isolateSuggestions)]}
            code={error.code}
            onRetry={state.prompts.length > 1 ? actions.undo : actions.reset}
            retryLabel={state.prompts.length > 1 ? 'Undo the last tap' : 'Start the selection again'}
          />
        </div>
      )}
      {error?.where === 'save' && (
        <ErrorState title={copy.saveFailed} whatFailed={error.message} dataSafe={copy.saveSafe} onRetry={() => void actions.save()} retryLabel="Try saving again" />
      )}
    </div>
  )
}

/** mobile: an error that appears below the stage is brought above the sticky bar (callback ref: runs on mount only) */
function scrollIntoViewOnMobile(el: HTMLElement | null) {
  if (el && window.matchMedia('(max-width: 767px)').matches) requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }))
}

/* ───────────── refine ───────────── */

function RefineTools({ ctl, showOriginal, setShowOriginal, className }: ToolsProps & { className?: string }) {
  const { state, actions } = ctl
  const n = state.prompts.length
  // refine/isolating always have at least one tap, so Undo/Reset are never dead buttons here
  return (
    <div className={cn('flex flex-wrap items-center gap-2 scroll-mb-28', className)} role="toolbar" aria-label="Refine the selection">
      <ToggleGroup
        type="single"
        value={state.tapMode}
        onValueChange={(v) => v && actions.setTapMode(v as 'add' | 'remove')}
        aria-label={copy.tapModeLabel}
      >
        <ToggleGroupItem value="add" aria-label="Taps add to the selection" className="min-h-11 px-4">
          + {copy.tapAdd}
        </ToggleGroupItem>
        <ToggleGroupItem value="remove" aria-label="Taps remove from the selection" className="min-h-11 px-4">
          − {copy.tapRemove}
        </ToggleGroupItem>
      </ToggleGroup>
      <IconButton label={`${copy.undo} (Ctrl+Z)`} icon={<Undo2 strokeWidth={1.75} />} onClick={actions.undo} aria-keyshortcuts="Control+Z" tooltipSide="top" />
      <IconButton label={copy.reset} icon={<RotateCcw strokeWidth={1.75} />} onClick={actions.reset} tooltipSide="top" />
      {state.result && (
        <IconButton
          label={copy.showOriginal}
          icon={showOriginal ? <Eye strokeWidth={1.75} /> : <EyeOff strokeWidth={1.75} />}
          pressed={showOriginal}
          onClick={() => setShowOriginal(!showOriginal)}
          tooltipSide="top"
        />
      )}
      {n >= MAX_PROMPTS && <p className="w-full text-small text-candy">{copy.maxPrompts}</p>}
    </div>
  )
}

/* ───────────── face ───────────── */

function FaceTools({ ctl, className }: { ctl: SummonController; className?: string }) {
  const { state, actions, inside } = ctl
  const d = state.draft
  if (!d || !inside) return null
  const on = faceOnProduct(d.anchor, inside)
  const busy = state.phase === 'saving'
  const adjust = (
    <IconButton
      label={copy.faceAdjust}
      icon={<ScanFace strokeWidth={1.75} />}
      disabled={busy}
      tooltipSide="top"
      onClick={() => {
        actions.editDraft(editAnchor)
        actions.announce(copy.faceAdjusting)
      }}
    />
  )
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
      {d.anchorStatus === 'confirmed' && (
        <p className="flex items-center gap-2 font-mono text-label uppercase tracking-label text-ecto">
          <Check className="size-4" strokeWidth={3} aria-hidden /> {copy.faceConfirmedShort}
        </p>
      )}
      {d.anchorStatus !== 'adjusted' && adjust}
      {!on && <p className="text-small text-candy">{copy.faceOff}</p>}
    </div>
  )
}

/* ───────────── buttons ───────────── */

function IntroButtons({ ctl, onPickFile }: { ctl: SummonController; onPickFile: () => void }) {
  const onSummon = (source: SummonSource) => {
    if (source !== 'button') bumpPossession('scream')
    ctl.actions.openCamera()
  }
  return (
    <div className="flex w-full flex-col gap-3 md:flex-row md:flex-wrap md:items-start md:justify-between">
      <ScreamButton onSummon={onSummon} className="md:ml-auto md:items-end md:text-right md:[&_p]:ml-auto">
        {copy.summon}
      </ScreamButton>
      {/* md+: upload and the example live in the left column next to the drop zone */}
      <div className="flex flex-wrap gap-3 md:hidden">
        <StickerButton variant="secondary" icon={<ImageUp strokeWidth={1.75} />} onClick={onPickFile}>
          {copy.upload}
        </StickerButton>
        <StickerButton variant="ghost" icon={<Sparkles strokeWidth={1.75} />} onClick={() => void ctl.actions.loadExample()}>
          {copy.example}
        </StickerButton>
      </div>
    </div>
  )
}

/** focus the next action after the face is confirmed and keep the waking creature on screen (B3) */
function afterConfirm(reduced: boolean) {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>('#summon-actions [data-save]')?.focus({ preventScroll: true })
    document.getElementById('summon-stage')?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  })
}

/** one phase: its secondary buttons and its single primary (null when the phase has none) */
function phaseButtons({ ctl, skipRef, onPickFile, reduced }: ButtonArgs): { secondary: ReactNode; primary: ReactNode } {
  const { state, cam, actions, burst, videoReady, cameraCount, inside } = ctl
  const { phase } = state
  const failure = 'failure' in cam.state ? cam.state.failure : null

  switch (phase) {
    case 'intro':
      return { secondary: null, primary: null }
    case 'camera':
      if (failure) {
        // the PermissionState card on the stage carries the one primary (upload) and the retry
        return {
          secondary: (
            <>
              <StickerButton variant="ghost" onClick={actions.closeCamera}>
                {copy.closeCamera}
              </StickerButton>
              <StickerLink to="/crypt" variant="secondary">
                {copy.demoCrypt}
              </StickerLink>
            </>
          ),
          primary: null,
        }
      }
      return {
        secondary: (
          <>
            <StickerButton variant="ghost" onClick={actions.closeCamera} aria-keyshortcuts="Escape">
              {copy.closeCamera}
            </StickerButton>
            <StickerButton variant="secondary" icon={<ImageUp strokeWidth={1.75} />} onClick={onPickFile}>
              {copy.upload}
            </StickerButton>
            {cameraCount > 1 && cam.state.status === 'granted' && (
              <IconButton label={copy.flipCamera} icon={<SwitchCamera strokeWidth={1.75} />} onClick={() => void actions.flipCamera()} className="size-11" />
            )}
          </>
        ),
        primary: (
          <StickerButton
            variant="primary"
            size="lg"
            icon={<Camera strokeWidth={1.75} />}
            disabled={cam.state.status !== 'granted' || !videoReady}
            disabledReason={copy.captureWaiting}
            loading={!!burst}
            loadingLabel={copy.burst}
            onClick={() => void actions.capture()}
          >
            {copy.capture}
          </StickerButton>
        ),
      }
    case 'review':
      return {
        secondary: (
          <>
            <StickerButton variant="ghost" onClick={actions.clearSource}>
              {copy.remove}
            </StickerButton>
            <StickerButton variant="secondary" icon={<ImageUp strokeWidth={1.75} />} onClick={onPickFile}>
              {copy.replace}
            </StickerButton>
          </>
        ),
        primary: (
          <StickerButton variant="primary" size="lg" onClick={actions.usePhoto}>
            {copy.usePhoto}
          </StickerButton>
        ),
      }
    case 'select':
    case 'isolating':
      // after a failed isolation the same centre tap would fail again: a new photo is the real way forward
      if (phase === 'select' && state.error?.where === 'isolate') {
        const flat = state.error.code === 'bad-mask:flat-frame'
        return {
          secondary: flat ? null : (
            <StickerButton variant="ghost" onClick={() => actions.tap(0.5, 0.5)}>
              {copy.selectCentre}
            </StickerButton>
          ),
          primary: (
            <StickerButton variant="primary" size="lg" icon={<ImageUp strokeWidth={1.75} />} onClick={onPickFile}>
              {copy.replace}
            </StickerButton>
          ),
        }
      }
      return {
        secondary: (
          <StickerButton variant="ghost" icon={<ImageUp strokeWidth={1.75} />} onClick={onPickFile} disabled={phase === 'isolating'} disabledReason="Wait for the isolation to finish">
            {copy.replace}
          </StickerButton>
        ),
        primary: (
          <StickerButton
            variant="primary"
            size="lg"
            loading={phase === 'isolating'}
            loadingLabel={copy.stages[Math.min(state.activeStep, 3)]}
            onClick={() => actions.tap(0.5, 0.5)}
          >
            {copy.selectCentre}
          </StickerButton>
        ),
      }
    case 'refine':
      return {
        secondary: null,
        primary: (
          <StickerButton variant="primary" size="lg" icon={<Check strokeWidth={2} />} onClick={actions.accept}>
            {copy.looksRight}
          </StickerButton>
        ),
      }
    case 'lifting':
      return {
        secondary: null,
        primary: (
          <StickerButton variant="ghost" icon={<FastForward strokeWidth={1.75} />} onClick={() => skipRef.current()} aria-keyshortcuts="Escape">
            {copy.skip}
          </StickerButton>
        ),
      }
    case 'specimen':
    case 'saving': {
      const missing = missingStep(state)
      const d = state.draft
      const back = <IconButton label={copy.backToRefine} icon={<ArrowLeft strokeWidth={1.75} />} onClick={actions.backToRefine} disabled={phase === 'saving'} tooltipSide="top" />
      // B1: until the face is confirmed, confirming it IS the next step, so it is the one primary
      if (d && inside && d.anchorStatus !== 'confirmed') {
        const on = faceOnProduct(d.anchor, inside)
        return {
          secondary: back,
          primary: (
            <StickerButton
              variant="primary"
              size="lg"
              icon={<Check strokeWidth={2} />}
              data-confirm-face
              disabled={!on || phase === 'saving'}
              disabledReason={copy.faceOffReason}
              onClick={() => {
                actions.editDraft((x) => confirmAnchor(x, inside))
                actions.announce(copy.faceConfirmed)
                afterConfirm(reduced)
              }}
            >
              {copy.faceConfirm}
            </StickerButton>
          ),
        }
      }
      return {
        secondary: back,
        primary: (
          <StickerButton
            variant="primary"
            size="lg"
            data-save
            disabled={!!missing}
            disabledReason={missing ? copy.missing[missing] : undefined}
            loading={phase === 'saving'}
            loadingLabel={copy.saving}
            onClick={() => void actions.save()}
          >
            {copy.bringToLife}
          </StickerButton>
        ),
      }
    }
  }
}
