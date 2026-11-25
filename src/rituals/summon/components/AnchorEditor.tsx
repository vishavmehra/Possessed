/**
 * F06 face anchor editor, drawn over the real cutout. Drag, or focus + arrow keys (Shift = 5 %). Moves that would
 * take the face off the product are refused and announced. Size lives in the label (slider); confirm too.
 */
import { useId, useRef, useState } from 'react'
import { Slider } from '@/components/ui/slider'
import type { FaceAnchor } from '@shared/schemas'
import { cn } from '@/lib/utils'
import { faceSize, moveAnchor, type Draft, type InsideFn } from '../lib/draft'
import { copy } from '../lib/copy'

interface Props {
  anchor: FaceAnchor
  status: Draft['anchorStatus']
  inside: InsideFn
  onChange: (update: (d: Draft) => Draft) => void
  announce: (msg: string) => void
  disabled?: boolean
}

export function AnchorEditor({ anchor, status, inside, onChange, announce, disabled }: Props) {
  const [refused, setRefused] = useState(false)
  const dragRefused = useRef(false)
  const dragging = useRef(false)
  const { w, h } = faceSize(anchor)

  /** try a move against the current anchor; returns false when refused */
  const attempt = (patch: { x?: number; y?: number }) => {
    const probe = moveAnchor({ anchor } as Draft, patch, inside)
    if (probe.refused) {
      setRefused(true)
      return false
    }
    setRefused(false)
    onChange((d) => moveAnchor(d, patch, inside).draft)
    return true
  }

  const where = (a: { x: number; y: number }) => `${Math.round(a.x * 100)} percent across, ${Math.round(a.y * 100)} percent down`

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${copy.faceHandle} Face at ${where(anchor)}.${status === 'confirmed' ? ` ${copy.faceConfirmed}.` : ''}`}
      data-face-anchor={`${anchor.x.toFixed(3)},${anchor.y.toFixed(3)}`}
      className={cn(
        'absolute touch-none rounded-[50%] border-2 outline-offset-4 transition-colors duration-(--dur-micro)',
        status === 'confirmed' ? 'border-solid border-ecto bg-ecto/10' : 'border-dashed border-ecto bg-void/10',
        refused && 'border-candy',
        disabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
      )}
      style={{ left: `${(anchor.x - w / 2) * 100}%`, top: `${(anchor.y - h / 2) * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
      onPointerDown={(e) => {
        if (disabled) return
        e.currentTarget.setPointerCapture(e.pointerId)
        dragging.current = true
        dragRefused.current = false
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return
        const parent = e.currentTarget.parentElement?.getBoundingClientRect()
        if (!parent) return
        const ok = attempt({ x: (e.clientX - parent.left) / parent.width, y: (e.clientY - parent.top) / parent.height })
        if (!ok) dragRefused.current = true
      }}
      onPointerUp={() => {
        if (!dragging.current) return
        dragging.current = false
        announce(dragRefused.current ? copy.faceOff : `Face moved to ${where(anchor)}.`)
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.05 : 0.01
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        if (!d) return
        e.preventDefault()
        const next = { x: anchor.x + d[0]!, y: anchor.y + d[1]! }
        announce(attempt(next) ? `Face moved to ${where(next)}.` : copy.faceOff)
      }}
    >
      {/* a hint of the face that will live here */}
      <span aria-hidden className="absolute left-[30%] top-[38%] size-[14%] min-h-1 min-w-1 rounded-pill bg-bone/80" />
      <span aria-hidden className="absolute right-[30%] top-[38%] size-[14%] min-h-1 min-w-1 rounded-pill bg-bone/80" />
      <span aria-hidden className="absolute left-1/2 top-[64%] h-[10%] w-[28%] -translate-x-1/2 rounded-b-pill border-2 border-t-0 border-bone/80" />
    </button>
  )
}

/** Face size (scale) slider; growing the face off the product is refused and announced. */
export function FaceSizeSlider({ d, inside, onChange, announce, disabled }: { d: Draft; inside: InsideFn; onChange: (u: (x: Draft) => Draft) => void; announce: (m: string) => void; disabled?: boolean }) {
  const id = useId()
  const size = Math.round(faceSize(d.anchor).w * 100)
  return (
    <div className="flex items-center gap-3">
      <span id={id} className="shrink-0 font-mono text-label uppercase tracking-label text-ash">
        {copy.faceSize}
      </span>
      <Slider
        aria-labelledby={id}
        className="flex-1"
        min={8}
        max={90}
        step={1}
        value={[size]}
        disabled={disabled}
        getAriaValueText={(v) => `face width ${v} percent`}
        onValueChange={([v]) => {
          if (moveAnchor(d, { scale: v! / 100 }, inside).refused) announce(copy.faceOff)
          else onChange((x) => moveAnchor(x, { scale: v! / 100 }, inside).draft)
        }}
      />
    </div>
  )
}
