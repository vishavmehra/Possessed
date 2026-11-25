/**
 * The reel fan-out (docs/12 section 4.6, FEATURE-PROPOSALS rank 6): one brief, three hook variants, dealt as three
 * portrait reels. Each poster is drawn by the SAME renderFrame as the file, from the whole guarded script that hook
 * would export. Choosing a card makes it the active reel on the stage (one primary action stays: Export).
 * Motion: "fan-out" (batch reveal) with Motion; reduced motion = cards appear in place. Failed hooks are never drawn
 * as reels: they show the reason and a retry.
 */
import { useEffect, useMemo, useRef } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { motion } from 'motion/react'
import { RadioGroup as RG } from 'radix-ui'
import type { HookStyle, ReelScript } from '@shared/schemas'
import { IconButton, RitualLoader } from '@/components/ui'
import { cn } from '@/lib/utils'
import { buildReelPlan, frameTimeMs, REEL_H, REEL_W, renderFrame, type ReelPlan } from '@/engine/reel'
import { ensureReelFonts } from '@/engine/reel/fonts'
import { useMidnight, useReducedMotion } from '@/state/session'
import { duration, ease, stagger } from '@/styles/motion'
import { deckOrder, fmtSec, HOOK_LABEL, pickPosterGroup, posterMsFor } from '../reelOps'
import type { Unleash } from '../useUnleash'

const COUNT_WORD = ['No', 'One', 'Two', 'Three'] as const
/** fanned like a hand of cards: outer cards tilt out, the middle one sits high */
const FAN = [
  { rotate: -7, y: 8 },
  { rotate: 0, y: 0 },
  { rotate: 7, y: 8 },
] as const

/** The frame a viewer sees once the hook caption has landed (same rule as the sample poster). */
export const posterTimeMs = (plan: ReelPlan): number => {
  const groups = plan.timeline.scenes.find((s) => s.groups.length > 0)?.groups ?? []
  const ms = posterMsFor(pickPosterGroup(groups, plan.timeline.hook.endMs), plan.timeline.hook.endMs)
  return frameTimeMs(Math.round((ms * plan.timeline.fps) / 1000), plan.timeline.fps)
}

export function ReelDeck({ u, layout = 'fan' }: { u: Unleash; layout?: 'fan' | 'row' }) {
  const reduced = useReducedMotion()
  const view = deckOrder(u.variants, u.script?.hookStyle)
  const landed = view.slots.length - view.pending.length

  if (!u.script && !u.writing) return null
  if (view.slots.length === 0) return null
  if (!view.settled) {
    // the first write already shows its measured loader on the stage
    if (!u.script) return null
    return (
      <div className="rounded-panel border border-slab bg-crypt/60 p-3">
        <RitualLoader
          size="sm"
          layout="inline"
          label="Writing three reels from one brief…"
          progress={landed / Math.max(1, view.slots.length)}
          detail={`${landed} of ${view.slots.length} hooks written`}
        />
      </div>
    )
  }

  const n = view.ready.length
  const busy = u.stale || u.exp.status === 'running' || u.writing
  return (
    <section aria-labelledby="unleash-deck-h" className={cn('flex flex-col gap-2', layout === 'row' && 'items-center')}>
      <h3 id="unleash-deck-h" className="font-mono text-label uppercase tracking-label text-ash">
        {COUNT_WORD[n]} {n === 1 ? 'reel' : 'reels'} from one brief
      </h3>
      <RG.Root
        value={view.selected ?? ''}
        onValueChange={(v) => u.chooseHook(v as HookStyle)}
        aria-labelledby="unleash-deck-h"
        orientation="horizontal"
        className={cn('flex items-start', layout === 'fan' ? 'justify-center pt-2 pb-1' : 'justify-center gap-3')}
      >
        {view.slots.map((slot, i) => {
          const fan = FAN[i] ?? FAN[1]
          const offset = layout === 'fan' ? (1 - i) * 72 : 0
          return (
            <motion.div
              key={slot.hook}
              // fan-out: dealt from one stacked pile into a hand (batch reveal)
              initial={reduced ? { opacity: 0 } : { opacity: 0, x: offset, rotate: 0, y: 0 }}
              animate={{ opacity: 1, x: 0, rotate: layout === 'fan' ? fan.rotate : fan.rotate / 2, y: layout === 'fan' ? fan.y : 0 }}
              transition={{ duration: reduced ? duration.micro : duration.card * 1.5, ease: ease.out, delay: reduced ? 0 : 0.08 + i * stagger.loose }}
              className={cn('relative', layout === 'fan' && i > 0 && '-ml-7', view.selected === slot.hook ? 'z-[2]' : 'z-[1]')}
            >
              {slot.status === 'ready' ? (
                <DeckCard u={u} hook={slot.hook} selected={view.selected === slot.hook} disabled={busy} compact={layout === 'row'} />
              ) : (
                <FailedCard u={u} hook={slot.hook} reason={slot.status === 'failed' ? slot.reason : ''} compact={layout === 'row'} />
              )}
            </motion.div>
          )
        })}
      </RG.Root>
      {u.stale && <p className="text-small text-ash">These reels were written for your earlier settings.</p>}
    </section>
  )
}

function DeckCard({ u, hook, selected, disabled, compact }: { u: Unleash; hook: HookStyle; selected: boolean; disabled: boolean; compact: boolean }) {
  const midnight = useMidnight()
  const script = u.variantScript(hook)
  const plan = useMemo(() => posterPlan(script, u, midnight), [script, u.slots, u.baseBrand, midnight]) // eslint-disable-line react-hooks/exhaustive-deps
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!plan) return
    let alive = true
    void ensureReelFonts()
      .catch(() => undefined)
      .then(() => {
        const ctx = alive ? canvas.current?.getContext('2d') : null
        if (!ctx) return
        try {
          renderFrame(ctx, posterTimeMs(plan), plan)
        } catch {
          /* the card still names its hook in text */
        }
      })
    return () => {
      alive = false
    }
  }, [plan])

  const hookText = script?.hook ?? ''
  const length = plan ? fmtSec(plan.timeline.totalMs) : ''
  return (
    <RG.Item
      value={hook}
      disabled={disabled}
      // arrows move between cards (roving focus); Enter or Space makes the focused reel the active one
      onKeyDownCapture={(e) => {
        if (e.key === 'Enter' && !disabled) {
          e.preventDefault()
          u.chooseHook(hook)
        }
      }}
      aria-label={`${HOOK_LABEL[hook]} reel${length ? `, ${length.toLowerCase()}` : ''}: ${hookText}`}
      className={cn(
        'group flex flex-col items-center gap-1.5 rounded-sticker p-1 text-left outline-none transition-transform duration-150',
        'focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus)',
        'enabled:hover:-translate-y-1.5 disabled:cursor-not-allowed',
        selected && '-translate-y-2',
      )}
    >
      <span
        className={cn(
          'relative block overflow-hidden rounded-sticker border-[3px] bg-void transition-[border-color,box-shadow] duration-150',
          compact ? 'w-[92px]' : 'w-[72px] 2xl:w-[88px]',
          selected ? 'border-violet shadow-hard-violet' : 'border-bone/70 shadow-hard-sm group-enabled:group-hover:border-bone',
        )}
        style={{ aspectRatio: `${REEL_W} / ${REEL_H}` }}
      >
        <canvas ref={canvas} width={216} height={384} aria-hidden className="block h-full w-full" />
        {selected && (
          <span aria-hidden className="absolute right-1 top-1 grid size-5 place-items-center rounded-full border-2 border-void bg-violet text-void">
            <Check className="size-3" strokeWidth={3.5} />
          </span>
        )}
      </span>
      {/* in the fan the cards overlap, so only the chosen card shows its caption (each card's name is in its aria-label) */}
      <span aria-hidden className={cn('flex flex-col items-center whitespace-nowrap', !compact && !selected && 'invisible')}>
        <span className={cn('font-mono text-micro uppercase tracking-label', selected ? 'text-bone' : 'text-ash')}>{HOOK_LABEL[hook]}</span>
        {length && <span className="font-mono text-micro tabular-nums text-dust">{length}</span>}
      </span>
    </RG.Item>
  )
}

function FailedCard({ u, hook, reason, compact }: { u: Unleash; hook: HookStyle; reason: string; compact: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1.5 p-1">
      <div
        className={cn('grid place-items-center rounded-sticker border-2 border-dashed border-candy/60 bg-crypt p-2 text-center', compact ? 'w-[92px]' : 'w-[72px] 2xl:w-[88px]')}
        style={{ aspectRatio: `${REEL_W} / ${REEL_H}` }}
      >
        <div className="flex flex-col items-center gap-2">
          <p className="text-micro leading-tight text-candy" title={reason}>
            No {HOOK_LABEL[hook].toLowerCase()} reel. The spirit could not write it.
          </p>
          <IconButton size="sm" label={`Retry the ${HOOK_LABEL[hook]} hook`} icon={<RotateCcw strokeWidth={1.75} />} onClick={() => void u.retryHook(hook)} />
        </div>
      </div>
      <span className="font-mono text-micro uppercase tracking-label text-dust">{HOOK_LABEL[hook]}</span>
    </div>
  )
}

function posterPlan(script: ReelScript | null, u: Unleash, midnight: boolean): ReelPlan | null {
  if (!script || !u.slots) return null
  try {
    return buildReelPlan(script, u.slots.slots, { brand: { ...u.baseBrand, cta: script.callToAction || u.baseBrand.cta }, cursed: midnight })
  } catch {
    return null
  }
}
