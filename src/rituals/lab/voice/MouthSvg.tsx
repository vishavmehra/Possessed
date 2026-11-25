import { useId } from 'react'
import { VISEME_OPENNESS } from '@/engine/voice'
import type { VisemeId } from '@/engine/contracts'

/**
 * Lab-only SVG mouth: all nine VisemeIds are drawable, so lip-sync can be JUDGED by eye.
 * Shape = viseme; aperture = mouthOpen relative to that viseme's nominal opening.
 */
interface Shape {
  w: number // half width of the mouth
  h: number // nominal opening height
  smile: number // + raises the corners, - lowers them
  round?: boolean
  teeth?: boolean
  tongue?: boolean
}

export const SHAPES: Record<VisemeId, Shape> = {
  rest: { w: 30, h: 3, smile: 1 },
  closed: { w: 32, h: 1, smile: 0 },
  open: { w: 26, h: 44, smile: 0, tongue: true },
  wide: { w: 42, h: 20, smile: 3, teeth: true },
  round: { w: 15, h: 30, smile: 0, round: true },
  narrow: { w: 21, h: 11, smile: 0 },
  teeth: { w: 36, h: 14, smile: 1, teeth: true },
  smile: { w: 46, h: 13, smile: 11, teeth: true },
  frown: { w: 34, h: 3, smile: -13 },
}

const CX = 100
const CY = 132

const lensPath = (s: Shape, h: number) => {
  const cy = CY
  const l = CX - s.w
  const r = CX + s.w
  const cornerY = cy - s.smile
  const up = cy + s.smile * 0.8 - h * 0.55
  const down = cy + s.smile * 0.8 + h * 1.0
  return `M ${l} ${cornerY} Q ${CX} ${up} ${r} ${cornerY} Q ${CX} ${down} ${l} ${cornerY} Z`
}

export function MouthSvg({ viseme, mouthOpen, bare = false, size = 280, label }: { viseme: VisemeId; mouthOpen: number; bare?: boolean; size?: number; label?: string }) {
  const clipId = useId()
  const s = SHAPES[viseme]
  const nominal = Math.max(0.05, VISEME_OPENNESS[viseme])
  const aperture = viseme === 'rest' || viseme === 'closed' || viseme === 'frown' ? 1 : Math.min(1.15, Math.max(0.2, mouthOpen / nominal))
  const h = s.h * aperture
  const d = lensPath(s, h)
  const ink = { stroke: 'var(--color-bone)', strokeWidth: 3.5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }
  const interior = (
    <>
      {s.round ? (
        <ellipse cx={CX} cy={CY} rx={s.w * (0.7 + 0.3 * aperture)} ry={Math.max(2, h * 0.5)} style={{ fill: 'var(--color-void)', ...ink }} />
      ) : (
        <>
          <path d={d} style={{ fill: 'var(--color-void)' }} />
          <clipPath id={clipId}>
            <path d={d} />
          </clipPath>
          <g clipPath={`url(#${clipId})`}>
            {s.teeth && <rect x={CX - s.w} y={CY - s.smile - h * 0.6} width={s.w * 2} height={Math.max(2, h * 0.42)} style={{ fill: 'var(--color-bone)' }} />}
            {s.tongue && <ellipse cx={CX} cy={CY + h * 0.62} rx={s.w * 0.62} ry={h * 0.28} style={{ fill: 'var(--color-blood)' }} />}
          </g>
          <path d={d} style={{ fill: 'none', ...ink }} />
        </>
      )}
    </>
  )
  const text = label ?? `Mouth shape: ${viseme}`
  return (
    <svg viewBox={bare ? '40 70 120 90' : '0 0 200 200'} width={size} height={bare ? size * 0.75 : size} role="img" aria-label={text} className="block">
      {!bare && (
        <>
          <circle cx={100} cy={100} r={92} style={{ fill: 'var(--color-crypt)', stroke: 'var(--color-bone)', strokeWidth: 4 }} />
          {[68, 132].map((x) => (
            <g key={x}>
              <circle cx={x} cy={78} r={14} style={{ fill: 'var(--color-bone)' }} />
              <circle cx={x + 2} cy={80} r={6} style={{ fill: 'var(--color-void)' }} />
            </g>
          ))}
        </>
      )}
      {interior}
    </svg>
  )
}
