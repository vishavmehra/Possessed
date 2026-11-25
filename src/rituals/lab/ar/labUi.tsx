/** Small layout helpers for the AR sandbox. All visuals come from src/components/ui (Panel, Chip, StickerButton). */
import type { ReactNode } from 'react'
import { Panel, type PanelProps } from '@/components/ui/Panel'
import { cn } from '@/lib/utils'

export function Section({
  title,
  kicker,
  children,
  className,
  ...rest
}: { title: string; kicker?: string; children: ReactNode } & Omit<PanelProps, 'title'>) {
  return (
    <Panel as="section" {...rest} className={cn('space-y-3', className)}>
      {kicker && <p className="font-mono text-micro uppercase tracking-label text-ash">{kicker}</p>}
      <h2 className="font-display text-heading leading-tight text-bone">{title}</h2>
      <div className="space-y-3 text-small text-bone/85">{children}</div>
    </Panel>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  unit = '',
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  unit?: string
}) {
  return (
    <label className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-2 font-mono text-label">
      <span className="text-ash">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-full accent-[var(--color-ecto)]"
      />
      <span className="text-right text-bone">
        {value.toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}
        {unit}
      </span>
    </label>
  )
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-mono text-label text-bone/80', className)}>{children}</span>
}
