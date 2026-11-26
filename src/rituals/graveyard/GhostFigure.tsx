import type { Ref } from 'react'
import { cn } from '@/lib/utils'
import { GHOST_VIEWBOX, type GhostArt } from './ghostShapes'

/**
 * Shared gradients for every ghost and stone on the page. Rendered once by the page; elements reference them by id.
 * (A zero-size, not display:none, SVG: several browsers drop gradients defined in a display:none SVG.)
 */
export function GraveyardDefs() {
  return (
    <svg aria-hidden width="0" height="0" className="pointer-events-none absolute size-0" focusable="false">
      <defs>
        <linearGradient id="gy-ghost-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0.62 }} />
          <stop offset="0.7" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0.3 }} />
          <stop offset="1" style={{ stopColor: 'var(--color-violet)', stopOpacity: 0.26 }} />
        </linearGradient>
        <linearGradient id="gy-ghost-wisp" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0.34 }} />
          <stop offset="1" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0 }} />
        </linearGradient>
        <linearGradient id="gy-stone-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-rune)' }} />
          <stop offset="0.45" style={{ stopColor: 'var(--color-tomb)' }} />
          <stop offset="1" style={{ stopColor: 'var(--color-crypt)' }} />
        </linearGradient>
        <linearGradient id="gy-stone-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0.55 }} />
          <stop offset="0.5" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0.12 }} />
          <stop offset="1" style={{ stopColor: 'var(--color-bone)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>
    </svg>
  )
}

export interface GhostFigureProps {
  art: GhostArt
  /** eyes open (the ghost has been raised) */
  awake: boolean
  className?: string
  svgRef?: Ref<SVGSVGElement>
}

/**
 * One ghost: the product's silhouette as a translucent body with wisps for a tail, a face that sleeps or wakes,
 * and a mouth driven by the CSS variable `--mouth` (0..1), which the page sets from the speech engine every frame.
 */
export function GhostFigure({ art, awake, className, svgRef }: GhostFigureProps) {
  const m = art.mouth
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${GHOST_VIEWBOX.w} ${GHOST_VIEWBOX.h}`}
      aria-hidden
      focusable="false"
      data-awake={awake ? '' : undefined}
      data-kind={art.kind}
      className={cn('gy-ghost overflow-visible', className)}
    >
      <g style={{ transform: `rotate(${art.tilt}deg)`, transformOrigin: '60px 80px' }}>
        {art.wisps.map((d, i) => (
          <path key={`w${i}`} d={d} fill="url(#gy-ghost-wisp)" />
        ))}
        {art.body.map((d, i) => (
          <path key={`b${i}`} d={d} fill="url(#gy-ghost-body)" className="stroke-bone/70" strokeWidth={1.3} strokeLinejoin="round" />
        ))}
        {art.lines.map((d, i) => (
          <path key={`l${i}`} d={d} fill="none" className="stroke-bone/45" strokeWidth={1.1} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {art.marks.map((c, i) => (
          <circle key={`m${i}`} cx={c.x} cy={c.y} r={c.r} className="fill-bone/70" />
        ))}

        {art.eyes.map((e, i) => (
          <g key={`e${i}`}>
            <path className="gy-shut stroke-ink" fill="none" strokeWidth={1.7} strokeLinecap="round" d={`M${e.x - e.r} ${e.y - 0.5}Q${e.x} ${e.y + e.r * 0.95} ${e.x + e.r} ${e.y - 0.5}`} />
            <g className="gy-open">
              <ellipse cx={e.x} cy={e.y} rx={e.r} ry={e.r * 1.18} className="fill-ink" />
              <circle cx={e.x + e.r * 0.28} cy={e.y - e.r * 0.34} r={e.r * 0.3} className="fill-ecto" />
            </g>
          </g>
        ))}

        <path d={`M${m.x - m.w / 2} ${m.y}H${m.x + m.w / 2}`} className="stroke-ink" strokeWidth={1.6} strokeLinecap="round" />
        <ellipse
          className="gy-mouth fill-ink"
          cx={m.x}
          cy={m.y}
          rx={m.w / 2}
          ry={m.w * 0.36}
          style={{ transformOrigin: `${m.x}px ${m.y}px`, transformBox: 'view-box' }}
        />

        {art.accessory && (
          <g className="gy-accessory" data-accessory={art.accessory.kind}>
            {art.accessory.fill.map((d, i) => (
              <path key={`af${i}`} d={d} className="fill-bone/40 stroke-bone/80" strokeWidth={1.2} strokeLinejoin="round" />
            ))}
            {art.accessory.solid.map((d, i) => (
              <path key={`as${i}`} d={d} className="fill-ink stroke-ink" strokeWidth={1} strokeLinejoin="round" />
            ))}
            {art.accessory.stroke.map((d, i) => (
              <path key={`ak${i}`} d={d} fill="none" className="stroke-bone/85" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </g>
        )}
      </g>
    </svg>
  )
}
