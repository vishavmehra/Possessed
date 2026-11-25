/**
 * The 9:16 stage: ReelPreview fed by the SAME plan the exporter receives, an optional safe-area guide, the scene
 * strip, export progress, and a paper specimen label with the file facts. Before a plan exists it holds the creature
 * itself. The export success beat lands HERE (stamp + measured file facts), never only in a side column.
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router'
import { Play } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip, ErrorState, Meter, Panel, RitualLoader, Stamp, StickerButton } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { ReelScript } from '@shared/schemas'
import { REEL_H, REEL_W, renderFrame, sceneIndexAt, type ReelPlan } from '@/engine/reel'
import { ensureReelFonts } from '@/engine/reel/fonts'
import { ReelPreview } from '@/engine/reel/ReelPreview'
import { useReducedMotion } from '@/state/session'
import { cardFor } from '../formats'
import { fmtBytes, fmtSec, HOOK_LABEL, pickPosterGroup } from '../reelOps'
import { QUALITY, type Unleash } from '../useUnleash'
import { ExportProgress } from './OutputPanels'
import { posterTimeMs, ReelDeck } from './ReelDeck'

/** engine/reel/captions.ts: captions live in an 880 px wide band of the 1080 px frame, above the 360 px platform zone */
const SIDE = ((REEL_W - 880) / 2 / REEL_W) * 100
const BOTTOM = (360 / REEL_H) * 100


export function ReelStage({
  u,
  current,
  onScene,
  safeArea,
  compact = false,
  aside,
  doneRef,
}: {
  u: Unleash
  current: number
  onScene: (i: number) => void
  safeArea: boolean
  compact?: boolean
  /** desktop/tablet: controls docked bottom-right of the stage, under the specimen label */
  aside?: React.ReactNode
  /** receives focus when an export succeeds (the success heading on the stage) */
  doneRef?: RefObject<HTMLHeadingElement | null>
}) {
  const reduced = useReducedMotion()
  // Keep the last plan of THIS script on stage while a rebuild is briefly null, so the player never remounts and its
  // playhead survives (jury: the playhead reset to 0 after a scrub). A new script always replaces it.
  const [kept, setKept] = useState<{ script: ReelScript | null; plan: ReelPlan } | null>(null)
  if (u.plan && kept?.plan !== u.plan) setKept({ script: u.script, plan: u.plan })
  const shownPlan = u.plan ?? (kept && u.script && kept.script === u.script ? kept.plan : null)
  const [atStart, setAtStart] = useState(true)
  const pending = Object.values(u.variants).filter((v) => v && v.status !== 'pending').length
  const showProgress = u.exp.status === 'running' || u.exp.status === 'error'

  return (
    <Panel as="section" variant="inset" padding="none" aria-label="Reel stage" className="@container relative overflow-visible">
      <div className={cn('flex flex-col items-center', compact ? 'gap-3 p-3' : 'gap-5 p-4 md:p-6 @lg:flex-row @lg:items-stretch @lg:justify-center')}>
        <div
          className={cn(
            'relative w-full',
            // compact: keep the player's time readout on one line instead of four (jury item 18)
            compact
              ? 'max-w-[min(100%,calc(56dvh*9/16))] [&_[aria-live=off]]:whitespace-nowrap'
              : 'max-w-[min(100%,calc((100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-236px)*9/16))] min-w-[220px] @lg:shrink-0 md:max-lg:max-w-[min(100%,calc(54dvh*9/16))]',
          )}
        >
          {shownPlan ? (
            <>
              <ReelPreview
                plan={shownPlan}
                audio={u.mix.status === 'ready' ? u.mix.buffer : null}
                resolution={540}
                maxWidth={440}
                onTimeChange={(t) => {
                  onScene(sceneIndexAt(shownPlan.timeline, t))
                  setAtStart(t === 0)
                }}
              />
              {atStart && !safeArea && <PosterFrame plan={shownPlan} />}
              {safeArea && <SafeAreaGuide />}
              {u.exp.status === 'done' && <StageStamp />}
            </>
          ) : u.samplePlan && !u.writing && !u.writeError && !u.script ? (
            <SampleReel u={u} plan={u.samplePlan} />
          ) : (
            <EmptyFrame u={u} pending={pending} />
          )}
          {reduced && shownPlan && (
            <p className="mt-2 text-small text-ash">This reel contains camera shake and flashes. It plays only when you press Play.</p>
          )}
          {compact && <CompactDone u={u} doneRef={doneRef} />}
        </div>

        {!compact && (
          <div className="flex w-full max-w-[440px] flex-col gap-5 @lg:min-w-44 @lg:max-w-64 @lg:flex-1 @lg:pt-2">
            <SpecimenLabel u={u} doneRef={doneRef} />
            <ReelDeck u={u} />
            {aside && <div className="flex flex-col gap-3 @lg:mt-auto">{aside}</div>}
          </div>
        )}
      </div>

      {showProgress && (
        <div className={cn('border-t border-slab py-2', compact ? 'px-3' : 'px-4 md:px-6')}>
          <ExportProgress u={u} />
        </div>
      )}
      {/* while frames render, the progress row takes the strip's place so it stays above the fold */}
      {shownPlan && u.exp.status !== 'running' && <SceneStrip plan={shownPlan} current={current} compact={compact} />}
      {u.stale && shownPlan && (
        <p role="status" className={cn('border-t border-slab py-3 text-small text-candy', compact ? 'px-3' : 'px-4 md:px-6')}>
          This preview is the {cardFor(shownPlan.script.format).label} you wrote before. Write it again to use the new format, rival or language.
        </p>
      )}
    </Panel>
  )
}

/**
 * While the player rests on 0:00, the stage shows the poster frame (the hook caption has landed) drawn by the SAME
 * renderFrame, so a new hook is visible at once. Labelled as a poster; it lifts the moment playback or a scrub moves
 * the playhead (the transport keeps showing the real playhead time).
 */
function PosterFrame({ plan }: { plan: ReelPlan }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ms = posterTimeMs(plan)
  useEffect(() => {
    let alive = true
    void ensureReelFonts()
      .catch(() => undefined)
      .then(() => {
        const ctx = alive ? canvas.current?.getContext('2d') : null
        if (!ctx) return
        try {
          renderFrame(ctx, ms, plan)
        } catch {
          /* the live frame underneath is still the real reel */
        }
      })
    return () => {
      alive = false
    }
  }, [plan, ms])
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 p-[3px]" style={{ maxWidth: 440 }}>
      <div className="relative w-full overflow-hidden rounded-[17px]" style={{ aspectRatio: `${REEL_W} / ${REEL_H}` }}>
        <canvas ref={canvas} width={540} height={960} className="block size-full" />
        <span className="absolute left-2 top-2 rounded-stamp bg-void/80 px-1.5 py-0.5 font-mono text-micro uppercase tracking-label text-bone">
          Poster frame
        </span>
      </div>
    </div>
  )
}

/**
 * Before a script exists: a poster frame of the sample reel drawn by the SAME renderFrame as the file. Until that first
 * frame is drawn the sleeping creature holds the stage with a loader; a failed draw says so and offers a retry.
 */
function SampleReel({ u, plan }: { u: Unleash; plan: ReelPlan }) {
  const name = u.main.creature.name
  const [playing, setPlaying] = useState(false)
  const [drawn, setDrawn] = useState<'waiting' | 'drawn' | 'failed'>('waiting')
  const [attempt, setAttempt] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const first = pickPosterGroup(plan.timeline.scenes.find((s) => s.groups.length > 0)?.groups ?? [], plan.timeline.hook.endMs)
  const posterMs = posterTimeMs(plan)
  useEffect(() => {
    if (playing) return
    let alive = true
    void ensureReelFonts()
      .catch(() => undefined)
      .then(() => {
        const ctx = alive ? canvas.current?.getContext('2d') : null
        if (!alive) return
        if (!ctx) return setDrawn('failed')
        try {
          renderFrame(ctx, posterMs, plan)
          setDrawn('drawn')
        } catch {
          setDrawn('failed')
        }
      })
    return () => {
      alive = false
    }
  }, [plan, posterMs, playing, attempt])

  const note = (
    <p className="flex min-w-[12rem] flex-1 flex-col gap-1 text-small leading-snug text-ash">
      <span className="flex items-center gap-2">
        <Chip tone="violet" size="sm">
          Sample
        </Chip>
        <span className="whitespace-nowrap font-mono text-micro uppercase tracking-label text-dust">Silent · {fmtSec(plan.timeline.totalMs)}</span>
      </span>
      <span>Template lines for {name}. Write the reel to make it yours.</span>
    </p>
  )
  if (playing) {
    return (
      <>
        <ReelPreview plan={plan} audio={null} resolution={540} maxWidth={440} autoPlay />
        <div className="mt-3">{note}</div>
      </>
    )
  }
  const caption = first?.words.map((w) => w.text).join(' ') ?? plan.script.hook
  return (
    <div style={{ maxWidth: 440 }}>
      <div
        className="relative w-full overflow-hidden rounded-[20px] border-[3px] border-bone bg-void shadow-hard-violet"
        style={{ aspectRatio: `${REEL_W} / ${REEL_H}` }}
      >
        <canvas
          ref={canvas}
          width={540}
          height={960}
          className={cn('block h-full w-full transition-opacity duration-300', drawn === 'drawn' ? 'opacity-100' : 'opacity-0')}
          role="img"
          aria-label={`Sample reel frame: ${name} on stage with the caption "${caption}"`}
        />
        {drawn !== 'drawn' && (
          <div className="absolute inset-0 grid">
            <div className="absolute inset-x-[10%] bottom-[6%] top-[30%]">
              <CreatureThumb creature={u.main.creature} product={u.main.product} sleeping />
            </div>
            <div className="relative z-[1] self-start p-4 pt-8">
              {drawn === 'waiting' ? (
                <RitualLoader label="Preparing the creature engine…" size="sm" />
              ) : (
                <ErrorState
                  title="The sample frame did not draw"
                  whatFailed="This browser could not paint the reel canvas."
                  dataSafe="Your creature is safe. Writing and exporting still work."
                  onRetry={() => {
                    setDrawn('waiting')
                    setAttempt((n) => n + 1)
                  }}
                  retryLabel="Draw it again"
                  announce={false}
                />
              )}
            </div>
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-3">
        <StickerButton variant="secondary" size="md" icon={<Play strokeWidth={2} />} onClick={() => setPlaying(true)} className="shrink-0">
          Play sample
        </StickerButton>
        {note}
      </div>
    </div>
  )
}

function EmptyFrame({ u, pending }: { u: Unleash; pending: number }) {
  return (
    <div
      className="relative grid w-full overflow-hidden rounded-[20px] border-[3px] border-bone/35 bg-void"
      style={{ aspectRatio: `${REEL_W} / ${REEL_H}` }}
    >
      <div className="absolute inset-x-[10%] bottom-[6%] top-[30%]">
        <CreatureThumb creature={u.main.creature} product={u.main.product} sleeping={!u.writing && !u.script} />
      </div>
      <div className="relative z-[1] flex flex-col items-center gap-3 self-start p-5 pt-8 text-center">
        {u.writing ? (
          <>
            <RitualLoader label="Writing your reel…" size="sm" />
            <Meter
              className="w-full max-w-[200px]"
              label="Hooks written"
              value={pending}
              max={3}
              valueText={`Hooks written ${pending} of 3`}
              size="sm"
            />
          </>
        ) : u.writeError ? (
          <ErrorState
            title="The spirit went quiet"
            whatFailed={u.writeError}
            dataSafe="Your brief and creature are still here."
            onRetry={() => void u.write()}
            retryLabel="Try again"
          />
        ) : u.script && !u.plan ? (
          <RitualLoader label="Waking the creature…" size="sm" />
        ) : !u.slots ? (
          // cold load: the creature renderer is still starting; say so instead of an empty frame
          <RitualLoader label="Preparing the creature engine…" size="sm" />
        ) : (
          <>
            <p className="font-mono text-label uppercase tracking-label text-dust">No reel yet</p>
            <p className="max-w-[22ch] font-display text-heading leading-tight text-bone">{u.main.creature.name} is waiting for a script.</p>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * The success beat ON the stage: the stamp thunks onto the frame's bottom-right corner, over the platform-button zone
 * (no product, no caption there) and half off the frame edge. Stamp skips its thunk under reduced motion.
 */
function StageStamp() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0" style={{ aspectRatio: `${REEL_W} / ${REEL_H}`, maxWidth: 440 }}>
      <Stamp tone="ecto" size="lg" rotate={-10} animate className="absolute -right-4 bottom-[6%] z-[2] bg-void/85">
        Exported
      </Stamp>
    </div>
  )
}

function SafeAreaGuide() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 p-[3px]" style={{ aspectRatio: `${REEL_W} / ${REEL_H}`, maxWidth: 440 }}>
      <div className="relative size-full overflow-hidden rounded-[17px]">
        <div
          className="absolute top-[4%] rounded-stamp border-2 border-dashed border-ecto/80"
          style={{ left: `${SIDE}%`, right: `${SIDE}%`, bottom: `${BOTTOM}%` }}
        />
        <div className="absolute inset-x-0 bottom-0 grid place-items-center bg-void/55" style={{ height: `${BOTTOM}%` }}>
          <span className="font-mono text-micro uppercase tracking-label text-bone/80">Platform buttons</span>
        </div>
        <span className="absolute left-[10%] top-[5%] font-mono text-micro uppercase tracking-label text-ecto">Caption safe area</span>
      </div>
    </div>
  )
}

function SceneStrip({ plan, current, compact }: { plan: ReelPlan; current: number; compact: boolean }) {
  const tl = plan.timeline
  return (
    <ol aria-label="Scene order" className={cn('flex gap-1 border-t border-slab py-3', compact ? 'px-3' : 'px-4 md:px-6')}>
      {tl.scenes.map((s) => (
        <li
          key={s.index}
          aria-current={current === s.index ? 'step' : undefined}
          style={{ flexGrow: s.durationMs }}
          className={cn(
            'min-w-0 basis-0 rounded-stamp border px-1.5 py-1 font-mono text-micro tabular-nums transition-colors duration-150',
            current === s.index ? 'border-violet bg-violet text-void' : 'border-slab text-dust',
          )}
        >
          <span className="block truncate">{s.sceneNumber}</span>
        </li>
      ))}
      <li
        aria-current={current >= tl.scenes.length ? 'step' : undefined}
        style={{ flexGrow: tl.endCard.endMs - tl.endCard.startMs }}
        className={cn(
          'min-w-0 basis-0 rounded-stamp border px-1.5 py-1 font-mono text-micro',
          current >= tl.scenes.length ? 'border-ecto bg-ecto text-void' : 'border-slab text-dust',
        )}
      >
        <span className="block truncate">End</span>
      </li>
    </ol>
  )
}

/** Measured facts of the exported file, for the stage label (never the plan's promises). */
function fileRows(u: Unleash): [string, string][] | null {
  if (u.exp.status !== 'done') return null
  const r = u.exp.result
  return [
    ['Format', cardFor(u.script?.format ?? u.format).label],
    ['Hook', u.script ? HOOK_LABEL[u.script.hookStyle] : '-'],
    ['Length', fmtSec(r.durationMs)],
    ['Frames', `${r.validation.measuredFrames} of ${r.validation.expectedFrames}`],
    ['Picture', `${r.width} x ${r.height}`],
    ['Size', fmtBytes(r.byteLength)],
    ['Audio', r.hasAudio ? (u.plan?.audio.dialogueMode === 'none' ? 'Music + effects' : 'Voice + music') : 'None'],
  ]
}

function SpecimenLabel({ u, doneRef }: { u: Unleash; doneRef?: RefObject<HTMLHeadingElement | null> }) {
  const p = u.plan
  const s = u.script
  const done = fileRows(u)
  const rows: [string, string][] = done ?? [
    ['Format', cardFor(s?.format ?? u.format).label],
    ['Hook', s ? HOOK_LABEL[s.hookStyle] : 'Not written'],
    ['Length', p ? fmtSec(p.timeline.totalMs) : `~${cardFor(u.format).seconds} S`],
    ['Frames', p ? `${p.timeline.frames} @ ${p.timeline.fps}` : '30 FPS'],
    ['Output', `${QUALITY[u.quality].label}`],
    ['File', u.support ? (u.support.supported ? (u.support.container ?? 'mp4').toUpperCase() : 'Unsupported') : 'Checking'],
  ]
  return (
    <Panel variant="specimen" padding="sm" tape="top" className="relative -rotate-1">
      <div className="flex items-start justify-between gap-2">
        <h2 ref={doneRef} tabIndex={-1} className="pt-1 font-mono text-micro font-bold uppercase tracking-label text-void/70 outline-none">
          {done ? 'Reel exported' : 'Specimen reel'}
        </h2>

      </div>
      {done && u.exp.status === 'done' ? (
        <p className="mt-1 break-all font-mono text-micro leading-snug text-void/80">{u.exp.fileName}</p>
      ) : (
        <p className="mt-1 font-sans text-small font-bold leading-snug text-void">{s?.title ?? `${u.main.creature.name}, unreleased`}</p>
      )}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-micro uppercase">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-void/60">{k}</dt>
            <dd className="text-right font-bold text-void tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {done && (
        <Link
          to={`/haunt/${u.main.creature.id}`}
          className="mt-2 inline-flex min-h-11 items-center font-mono text-label font-bold uppercase tracking-label text-void underline decoration-void/40 underline-offset-4 hover:decoration-void"
        >
          Haunt the real pack next
        </Link>
      )}
      {u.slots?.kind === 'stub' && (
        <Chip tone="candy" size="sm" className="mt-3">
          Simplified creature (WebGL unavailable)
        </Chip>
      )}
    </Panel>
  )
}

/** Mobile has no side label: the stamp and the measured file line land directly under the player. */
function CompactDone({ u, doneRef }: { u: Unleash; doneRef?: RefObject<HTMLHeadingElement | null> }) {
  if (u.exp.status !== 'done') return null
  const r = u.exp.result
  return (
    <div className="mt-3 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <h2 ref={doneRef} tabIndex={-1} className="font-sans text-small font-semibold text-bone outline-none">
          Reel exported
        </h2>
        <p className="font-mono text-micro uppercase tabular-nums tracking-label text-ash">
          {r.extension.toUpperCase()} · {fmtBytes(r.byteLength)} · {r.validation.measuredFrames} of {r.validation.expectedFrames} frames
        </p>
      </div>
    </div>
  )
}
