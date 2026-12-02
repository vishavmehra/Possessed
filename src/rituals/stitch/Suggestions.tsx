/**
 * Collab Matchmaker strip (F22): three suggested pairs from shared/matchmaker, each one tap away from the table.
 * Rule-based and labelled so: the reasons are templates over product data, never presented as AI writing.
 */
import { memo, useId } from 'react'
import { Check } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { DemoTag, Panel, Sigil } from '@/components/ui'
import { cn } from '@/lib/utils'
import { MATCH_COPY, SIGNAL_LABEL, reasonParts, type Suggestion } from './matches'
import type { SourceStatus, Specimen } from './model'

function Face({ spec, status }: { spec: Specimen; status?: SourceStatus }) {
  return (
    <span className="relative block size-12 shrink-0 overflow-hidden rounded-control bg-void/60">
      {status === 'ready' ? (
        <CreatureThumb creature={spec.creature} product={spec.product} fps={12} gaze={false} className="h-full w-full" />
      ) : (
        <span className="grid h-full w-full place-items-center text-dust">
          <Sigil name="specimen" size={18} strokeWidth={1.5} />
        </span>
      )}
    </span>
  )
}

function Reason({ text }: { text: string }) {
  return (
    <span className="font-sans text-small leading-snug text-ash">
      {reasonParts(text).map((p, i) =>
        p.hex ? (
          <span key={i} className="whitespace-nowrap font-mono text-micro uppercase text-bone">
            {/* a product colour from the scan, drawn as a swatch: data, not a theme colour */}
            <span aria-hidden className="mr-1 inline-block size-2.5 translate-y-px rounded-[2px] border border-bone/40 align-baseline" style={{ backgroundColor: p.hex }} />
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  )
}

export interface SuggestionsProps {
  items: Suggestion[]
  status: (productId: string) => SourceStatus | undefined
  /** key of the pair currently on the table, if it is one of the suggestions */
  activeKey: string | null
  disabled?: boolean
  onLoad: (s: Suggestion) => void
  className?: string
}

export const SuggestedPairs = memo(function SuggestedPairs({ items, status, activeKey, disabled, onLoad, className }: SuggestionsProps) {
  const hId = useId()
  const noteId = useId()
  if (items.length === 0) return null
  const anyDemo = items.some((s) => s.demo)
  return (
    <Panel as="section" padding="md" aria-labelledby={hId} data-stitch-suggestions="" className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={hId} className="font-sans text-heading font-semibold text-bone">
          {MATCH_COPY.title}
        </h2>
        {anyDemo && <DemoTag label={MATCH_COPY.demo} title="These pairs use Demo Crypt specimens" />}
      </div>
      <p id={noteId} className="mt-1 max-w-[62ch] font-sans text-small text-dust">
        {MATCH_COPY.note}
      </p>
      <ol className="mt-4 flex flex-col gap-3">
        {items.map((s) => {
          const on = s.key === activeKey
          return (
            <li key={s.key}>
              <button
                type="button"
                aria-pressed={on}
                aria-disabled={disabled || undefined}
                aria-describedby={noteId}
                // Label in Name: the visible text in order (pair, score, reason, signals, action); "(out of 100)" is ignored by the match
                aria-label={`${s.a.creature.name} + ${s.b.creature.name}. Score ${Math.round(s.score * 100)} (out of 100, from fixed rules). ${s.reason} ${s.signals.map((k) => SIGNAL_LABEL[k]).join(', ')}. ${on ? MATCH_COPY.loaded : MATCH_COPY.load}.`}
                data-stitch-suggestion={s.key}
                onClick={() => !disabled && onLoad(s)}
                className={cn(
                  'group flex w-full min-h-11 flex-col gap-2.5 rounded-sticker border-2 p-3 text-left transition-[border-color,background-color,transform] duration-150',
                  on ? 'border-violet bg-violet/10' : 'border-slab bg-tomb/60 hover:border-rune hover:bg-tomb',
                  disabled ? 'cursor-not-allowed opacity-60' : 'active:translate-y-px',
                )}
              >
                <span className="flex items-center gap-3">
                  <span className="flex shrink-0 items-center">
                    <Face spec={s.a} status={status(s.a.product.id)} />
                    {/* the seam between the two: dashed thread, the table's own grammar */}
                    <span aria-hidden className="mx-0.5 h-9 border-l-2 border-dashed border-violet/70" />
                    <Face spec={s.b} status={status(s.b.product.id)} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 break-words font-sans text-small font-semibold leading-tight text-bone">
                    <span>{s.a.creature.name}</span>{' '}
                    <span>
                      <span aria-hidden className="font-mono text-micro text-dust">+ </span>
                      {s.b.creature.name}
                    </span>
                  </span>{' '}
                  <span className="shrink-0 self-start text-right font-mono text-micro uppercase leading-tight tracking-label text-dust">
                    Score{' '}
                    <span className="block text-label font-bold text-bone">{Math.round(s.score * 100)}</span>
                  </span>
                </span>{' '}
                <Reason text={s.reason} />{' '}
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-slab pt-2 font-mono text-micro uppercase tracking-label">
                  {s.signals.map((k) => (
                    <span key={k} className="text-ash">
                      {SIGNAL_LABEL[k]}{' '}
                    </span>
                  ))}
                  <span className={cn('ml-auto inline-flex items-center gap-1', on ? 'text-[color-mix(in_oklab,var(--color-violet)_55%,var(--color-bone))]' : 'text-dust group-hover:text-bone')}>
                    {on ? (
                      <>
                        <Check aria-hidden className="size-3.5" strokeWidth={2} />
                        {MATCH_COPY.loaded}
                      </>
                    ) : (
                      MATCH_COPY.load
                    )}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
})
