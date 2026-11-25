import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Meter — a lab gauge: ectoplasm in a calibrated tube. Only for MEASURED values (render frames, upload
 * bytes, real scores). kind="progress" → role=progressbar (a task); kind="meter" → role=meter (a level).
 * For unknown durations use <RitualLoader/> instead — never fake a percentage.
 *
 *   <Meter label="Rendering reel" value={frame} max={total} valueText={`frame ${frame} of ${total}`} />
 *   <Meter kind="meter" label="Drama" value={0.8} tone="blood" showValue={false} />
 */
export interface MeterProps {
  label: ReactNode
  /** current value in [min, max] */
  value: number
  min?: number
  max?: number
  kind?: 'progress' | 'meter'
  tone?: 'ecto' | 'violet' | 'candy' | 'blood'
  /** human-readable value for assistive tech + the readout ("42 percent", "frame 212 of 540") */
  valueText?: string
  showValue?: boolean
  /** marks along the tube, in value units (e.g. thresholds [50, 80]) */
  marks?: number[]
  size?: 'sm' | 'md'
  /** hide the visible label (it is still the accessible name) */
  hideLabel?: boolean
  className?: string
}

const FILL = { ecto: 'bg-ecto', violet: 'bg-violet', candy: 'bg-candy', blood: 'bg-blood' } as const

export function Meter({
  label,
  value,
  min = 0,
  max = 1,
  kind = 'progress',
  tone = 'ecto',
  valueText,
  showValue = true,
  marks = [],
  size = 'md',
  hideLabel = false,
  className,
}: MeterProps) {
  const span = max - min || 1
  const ratio = Math.max(0, Math.min(1, (value - min) / span))
  const pct = Math.round(ratio * 100)
  const text = valueText ?? `${pct}%`
  const labelId = useId()

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className={cn('flex items-baseline justify-between gap-3', hideLabel && 'sr-only')}>
        <span id={labelId} className="font-mono text-label uppercase text-ash">
          {label}
        </span>
        {showValue && (
          <span className="font-mono text-label tabular-nums text-bone" aria-hidden>
            {text}
          </span>
        )}
      </div>
      <div
        role={kind === 'meter' ? 'meter' : 'progressbar'}
        aria-labelledby={labelId}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={text}
        className={cn(
          'relative overflow-hidden rounded-pill border-2 border-bone/75 bg-void shadow-[inset_0_2px_4px_rgb(0_0_0/0.6)]',
          size === 'sm' ? 'h-2.5' : 'h-4',
        )}
      >
        {/* calibration ticks every 10% */}
        <span
          aria-hidden
          className="absolute inset-0 opacity-50"
          style={{ backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 calc(10% - 1px), var(--color-rune) calc(10% - 1px) 10%)' }}
        />
        <span
          aria-hidden
          className={cn('absolute inset-y-0 left-0 w-full origin-left transition-transform duration-300 ease-out', FILL[tone])}
          style={{ transform: `scaleX(${ratio})` }}
        >
          {/* meniscus highlight */}
          <span className="absolute inset-x-0 top-0 h-[35%] bg-white/30" />
        </span>
        {marks.map((m) => (
          <span
            key={m}
            aria-hidden
            className="absolute inset-y-0 w-0.5 bg-bone/80"
            style={{ left: `${Math.max(0, Math.min(100, ((m - min) / span) * 100))}%` }}
          />
        ))}
      </div>
    </div>
  )
}
