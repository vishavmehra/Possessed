import { useId, type CSSProperties } from 'react'

export type FlameState = 'unlit' | 'lit' | 'low' | 'out'

/** ticks around a ring, as one path: the rune marks that the begin ritual wakes */
function ringTicks(cx: number, cy: number, rx: number, ry: number, n: number, len: number): string {
  const parts: string[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    const k = i % 3 === 0 ? 1.7 : 1
    parts.push(`M${(cx + rx * c).toFixed(1)} ${(cy + ry * s).toFixed(1)}L${(cx + (rx - len * k) * c).toFixed(1)} ${(cy + (ry - len * k * 0.3) * s).toFixed(1)}`)
  }
  return parts.join('')
}

const TICKS = ringTicks(500, 545, 352, 80, 48, 9)

/** the candle (wax, flame, smoke) is drawn at its old size and scaled about its base: the key light of the room */
const CANDLE_SCALE = 1.6
const CANDLE_BASE_Y = 590
/** the halo is centred on the (scaled) flame: 590 - 1.6 * (590 - 500) */
const GLOW_CY = 450

/**
 * The sAcance table: painted dark top with a thick front edge, a violet rune ring, and the single warm light of the room, the
 * candle. Decorative (aria-hidden). `viewBox` lets the mobile stage crop to the table's front. The ring has a static dashed
 * version (always there) and a solid drawn one (.seance-ring-draw) that the begin ritual strokes in with GSAP.
 *
 * `lean` (-1..1) tilts the flame toward the speaker. `pulse` is a counter: each increment replays the flame gutter and the
 * ring pulse (an interruption). `interrupting` is the static (reduced motion) form of the same cue.
 */
export function TableArt({
  flame,
  viewBox = '0 0 1000 625',
  className,
  lean = 0,
  pulse = 0,
  interrupting = false,
}: {
  flame: FlameState
  viewBox?: string
  className?: string
  lean?: number
  pulse?: number
  interrupting?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const lit = pulse > 0
  const style = { '--seance-lean': Math.max(-1, Math.min(1, lean)).toFixed(3) } as CSSProperties
  return (
    <svg viewBox={viewBox} preserveAspectRatio="none" aria-hidden focusable="false" className={className} style={style} data-flame={flame} data-interrupt={interrupting}>
      <defs>
        <linearGradient id={`${id}-top`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-tomb)" />
          <stop offset="1" stopColor="var(--color-crypt)" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="var(--color-candy)" stopOpacity="0.55" />
          <stop offset="0.4" stopColor="var(--color-candy)" stopOpacity="0.2" />
          <stop offset="1" stopColor="var(--color-candy)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-wax`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--color-bone)" />
          <stop offset="0.7" stopColor="var(--color-bone)" />
          <stop offset="1" stopColor="color-mix(in oklab, var(--color-bone) 70%, var(--color-void))" />
        </linearGradient>
      </defs>

      {/* the front edge: thickness reads as a heavy round table */}
      <ellipse cx="500" cy="572" rx="478" ry="124" style={{ fill: 'var(--color-ink)' }} />
      <ellipse cx="500" cy="566" rx="478" ry="124" style={{ fill: 'var(--color-void)', stroke: 'var(--color-slab)' }} strokeWidth="2" />
      {/* the top */}
      <ellipse cx="500" cy="545" rx="478" ry="124" fill={`url(#${id}-top)`} style={{ stroke: 'var(--color-bone)' }} strokeOpacity="0.2" strokeWidth="2.5" />
      <ellipse cx="500" cy="545" rx="452" ry="108" fill="none" style={{ stroke: 'var(--color-ink)' }} strokeOpacity="0.5" strokeWidth="2" />

      {/* rune rings */}
      <ellipse cx="500" cy="545" rx="352" ry="80" fill="none" style={{ stroke: 'var(--color-violet)' }} strokeOpacity="0.32" strokeWidth="2" strokeDasharray="3 11" />
      <path d={TICKS} fill="none" style={{ stroke: 'var(--color-violet)' }} strokeOpacity="0.38" strokeWidth="2" />
      <ellipse className="seance-ring seance-ring-draw" cx="500" cy="545" rx="352" ry="80" pathLength="1" fill="none" style={{ stroke: 'var(--color-violet)' }} strokeOpacity="0.8" strokeWidth="2.5" strokeDasharray="1" strokeDashoffset="0" />
      <ellipse className="seance-ring" cx="500" cy="545" rx="224" ry="50" fill="none" style={{ stroke: 'var(--color-violet)' }} strokeOpacity="0.25" strokeWidth="1.5" />
      {/* an interruption raps the table: the ring flares once (key = counter replays it) */}
      <ellipse key={`pulse${pulse}`} className="seance-ring-pulse" data-pulse={lit} cx="500" cy="545" rx="352" ry="80" fill="none" style={{ stroke: 'var(--color-violet)' }} strokeWidth="4" />

      {/* the halo: live energy, so it exists only while the candle burns (CSS, by data-flame) */}
      <circle className="seance-glow" cx="500" cy={GLOW_CY} r={190 * CANDLE_SCALE} fill={`url(#${id}-glow)`} />

      {/* the candle: the room's one warm light */}
      <g className="seance-candle" data-flame={flame} style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}>
        <g transform={`translate(500 ${CANDLE_BASE_Y}) scale(${CANDLE_SCALE}) translate(-500 -${CANDLE_BASE_Y})`}>
          <ellipse cx="500" cy="590" rx="36" ry="9" style={{ fill: 'var(--color-ink)' }} />
          <ellipse cx="500" cy="585" rx="34" ry="8.5" style={{ fill: 'var(--color-rune)', stroke: 'var(--color-ink)' }} strokeWidth="2" />
          <path d="M486 584V534a14 5 0 0 1 28 0v50a14 5 0 0 1-28 0Z" fill={`url(#${id}-wax)`} style={{ stroke: 'var(--color-ink)' }} strokeWidth="2.5" />
          <ellipse cx="500" cy="534" rx="14" ry="5" style={{ fill: 'color-mix(in oklab, var(--color-bone) 80%, var(--color-void))', stroke: 'var(--color-ink)' }} strokeWidth="2" />
          <path d="M509 536c0 9 3 12 2 20" fill="none" style={{ stroke: 'var(--color-bone)' }} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M500 534v-9" style={{ stroke: 'var(--color-ink)' }} strokeWidth="2.5" strokeLinecap="round" />
          {/* gutter (interruption) > lean (speaker) > flame (flicker): three wrappers so no two animate one transform */}
          <g key={`gutter${pulse}`} className="seance-gutter" data-pulse={lit}>
            <g className="seance-lean">
              <g className="seance-flame">
                <path d="M500 478c10 14 15 24 15 33a15 15 0 0 1-30 0c0-9 5-19 15-33Z" style={{ fill: 'var(--color-candy)', stroke: 'var(--color-ink)' }} strokeWidth="2" />
                <path d="M500 494c5 8 7 13 7 17a7 7 0 0 1-14 0c0-4 2-9 7-17Z" style={{ fill: 'var(--color-bone)' }} />
              </g>
            </g>
          </g>
          <path className="seance-smoke" d="M500 520c-9-10 9-18 0-30s8-18 2-28" fill="none" style={{ stroke: 'var(--color-ash)' }} strokeWidth="3" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  )
}
