import { useId, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * RitualLoader — the Possessed loading indicator. NOT a spinner: a dial of ticks, an inscription ring of the
 * five rituals, and an awakened eye. Honest by construction: it never invents progress or advances steps
 * by itself. Pass `progress` (0..1) only when you measure it; pass `activeStep` from real pipeline state.
 *
 *   <RitualLoader label="Preparing the creature engine…" />
 *   <RitualLoader steps={['Examining specimen', 'Finding its boundaries', 'Separating the body']} activeStep={1} />
 *   <RitualLoader label="Rendering reel" progress={frames / total} detail="frame 212 of 540" />
 */
export interface RitualLoaderProps {
  /** One honest, task-specific line ("Preparing the creature engine…"). */
  label?: ReactNode
  /** Real pipeline stages, in order. */
  steps?: string[]
  /** Index of the stage running now (driven by real state). Earlier steps render as done. */
  activeStep?: number
  /** Measured completion 0..1. Omit for indeterminate work. */
  progress?: number
  /** Small mono detail line (sizes, counts, model names). */
  detail?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  /** stack = centred column (screens, fallbacks); inline = dial left, text right (panels). */
  layout?: 'stack' | 'inline'
  /** Fill the available viewport area (route / Suspense fallbacks). */
  fullscreen?: boolean
  className?: string
}

const DIAL = { sm: 56, md: 104, lg: 156 } as const
const INSCRIPTION = 'SUMMON · POSSESS · STITCH · UNLEASH · HAUNT · '

export function RitualLoader({
  label,
  steps,
  activeStep,
  progress,
  detail,
  size = 'md',
  layout = 'stack',
  fullscreen = false,
  className,
}: RitualLoaderProps) {
  const id = useId()
  const pct = progress == null ? null : Math.max(0, Math.min(1, progress))
  const current = steps && activeStep != null ? steps[Math.max(0, Math.min(steps.length - 1, activeStep))] : undefined
  const headline = label ?? current ?? 'Working…'

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        'flex text-bone',
        layout === 'stack' ? 'flex-col items-center gap-5 text-center' : 'flex-row items-center gap-5 text-left',
        fullscreen && 'min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))] w-full justify-center p-8',
        className,
      )}
    >
      <RitualDial size={DIAL[size]} progress={pct} pathId={`rl-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`} detailed={size !== 'sm'} />

      <div className={cn('flex min-w-0 flex-col gap-2', layout === 'stack' && 'items-center')}>
        <p className={cn('font-sans font-medium text-balance', size === 'lg' ? 'text-lead' : 'text-body')}>{headline}</p>

        {pct != null && (
          <div className="flex items-center gap-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)} aria-label="Progress">
            <span className="relative block h-1.5 w-32 overflow-hidden rounded-pill bg-slab" aria-hidden>
              <span className="absolute inset-y-0 left-0 w-full origin-left bg-ecto transition-transform duration-300" style={{ transform: `scaleX(${pct})` }} />
            </span>
            <span className="font-mono text-label text-ash tabular-nums">{Math.round(pct * 100)}%</span>
          </div>
        )}

        {steps && steps.length > 0 && (
          <ol className="mt-1 flex flex-col gap-1.5 text-left" aria-label="Ritual stages">
            {steps.map((step, i) => {
              const state = activeStep == null ? 'pending' : i < activeStep ? 'done' : i === activeStep ? 'active' : 'pending'
              return (
                <li
                  key={step}
                  className={cn(
                    'flex items-center gap-2.5 font-mono text-label uppercase',
                    state === 'done' && 'text-dust',
                    state === 'active' && 'text-bone',
                    state === 'pending' && 'text-dust/70',
                  )}
                >
                  <span className="grid size-4 place-items-center" aria-hidden>
                    {state === 'done' ? (
                      <Check className="size-3.5 text-ecto" strokeWidth={2.5} />
                    ) : state === 'active' ? (
                      <span className="rl-led block size-2 rounded-[1px] bg-ecto" />
                    ) : (
                      <span className="block size-1.5 rounded-full border border-dust/70" />
                    )}
                  </span>
                  <span>{step}</span>
                  <span className="sr-only">{state === 'done' ? '(done)' : state === 'active' ? '(in progress)' : '(waiting)'}</span>
                </li>
              )
            })}
          </ol>
        )}

        {detail && <p className="font-mono text-micro uppercase text-dust">{detail}</p>}
      </div>
    </div>
  )
}

function RitualDial({ size, progress, pathId, detailed }: { size: number; progress: number | null; pathId: string; detailed: boolean }) {
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none" aria-hidden className="shrink-0 overflow-visible">
      {/* calibrated dial */}
      <circle cx="60" cy="60" r="57" stroke="var(--color-rune)" strokeWidth="1" />
      <circle cx="60" cy="60" r="52" stroke="var(--color-dust)" strokeWidth="4" strokeDasharray="0.7 4.745" opacity="0.7" />
      <circle cx="60" cy="60" r="51" stroke="var(--color-bone)" strokeWidth="6" strokeDasharray="1.1 25.6" opacity="0.85" />

      {detailed && (
        <g className="rl-spin-rev">
          <path id={pathId} d="M60,60 m-43,0 a43,43 0 1,1 86,0 a43,43 0 1,1 -86,0" />
          <text fill="var(--color-ash)" fontFamily="var(--font-mono)" fontSize="6.4" fontWeight="700">
            <textPath href={`#${pathId}`} textLength="268" lengthAdjust="spacing">
              {INSCRIPTION}
            </textPath>
          </text>
        </g>
      )}

      {/* progress ring: measured arc, or an orbiting segment while indeterminate */}
      <circle cx="60" cy="60" r={r} stroke="var(--color-slab)" strokeWidth="3" />
      {progress != null ? (
        <circle
          cx="60"
          cy="60"
          r={r}
          stroke="var(--color-ecto)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          transform="rotate(-90 60 60)"
          style={{ transition: 'stroke-dashoffset 300ms var(--ease-out)' }}
        />
      ) : (
        <g className="rl-orbit">
          <circle cx="60" cy="60" r={r} stroke="var(--color-ecto)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${c * 0.18} ${c}`} transform="rotate(-90 60 60)" />
        </g>
      )}

      {/* the awakened eye */}
      <g className="rl-breathe">
        <path d="M60 37.5 79.5 71.2H40.5Z" stroke="var(--color-violet)" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M46.5 60s5.4-7.6 13.5-7.6S73.5 60 73.5 60s-5.4 7.6-13.5 7.6S46.5 60 46.5 60Z" fill="var(--color-void)" stroke="var(--color-bone)" strokeWidth="1.6" />
        <circle cx="60" cy="60" r="4.4" fill="var(--color-ecto)" />
        <path d="M60 56.6v6.8" stroke="var(--color-void)" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    </svg>
  )
}

/** 1em inline spinner for buttons and inline status. Decorative (aria-hidden); pair with text. */
export function RitualSpinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn('size-[1.15em] shrink-0', className)}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" strokeDasharray="1.2 2.33" />
      <g className="rl-orbit">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="12 60" transform="rotate(-90 12 12)" />
      </g>
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </svg>
  )
}
