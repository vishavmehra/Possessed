import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { TimelinePoint } from '@shared/whispers'
import { Panel, ToggleGroup, ToggleGroupItem } from '@/components/ui'
import { C } from './copy'
import { Section } from './parts'
import { niceMax, plural } from './view'

const H = 168
const M = { top: 14, right: 14, bottom: 26, left: 34 }

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** One series, one baseline at 0, a 2px line. Tooltip on hover and on focus (arrow keys), and a table view with the same numbers. */
export function VolumeChart({ points, unit }: { points: readonly TimelinePoint[]; unit: 'day' | 'week' }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const enough = points.length >= 5
  return (
    <Section
      title={C.volume.title}
      sub={`${plural(points.reduce((n, p) => n + p.count, 0), 'question')} over ${plural(points.length, unit)}`}
      id="volume"
      actions={
        enough ? (
          <ToggleGroup type="single" value={view} aria-label="Volume view" onValueChange={(v) => (v === 'chart' || v === 'table') && setView(v)}>
            <ToggleGroupItem value="chart" className="coarse:h-11">
              {C.volume.chart}
            </ToggleGroupItem>
            <ToggleGroupItem value="table" className="coarse:h-11">
              {C.volume.table}
            </ToggleGroupItem>
          </ToggleGroup>
        ) : undefined
      }
    >
      <Panel padding="md">
        {!enough ? (
          <p className="text-body text-ash">{C.volume.tooFew(points.length)}</p>
        ) : view === 'chart' ? (
          <Line points={points} unit={unit} />
        ) : (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full border-collapse text-left text-small">
              <caption className="sr-only">{C.volume.title}</caption>
              <thead>
                <tr className="border-b border-slab font-mono text-label uppercase text-dust">
                  <th scope="col" className="px-2 py-2 font-normal">
                    {C.volume.colDate}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-normal">
                    {C.volume.colQuestions}
                  </th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.start} className="border-b border-slab/70 last:border-0">
                    <th scope="row" className="px-2 py-1.5 font-normal text-bone">
                      {dayLabel(p.start)}
                    </th>
                    <td className="px-2 py-1.5 text-right font-mono text-bone tabular-nums">{p.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Section>
  )
}

function Line({ points, unit }: { points: readonly TimelinePoint[]; unit: 'day' | 'week' }) {
  const [box, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const n = points.length
  const max = niceMax(points.reduce((m, p) => Math.max(m, p.count), 0))
  const innerW = Math.max(0, width - M.left - M.right)
  const innerH = H - M.top - M.bottom
  const x = (i: number) => M.left + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW)
  const y = (v: number) => M.top + innerH - (v / max) * innerH

  const path = useMemo(() => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.count).toFixed(1)}`).join(' '), [points, innerW, max]) // eslint-disable-line react-hooks/exhaustive-deps
  const area = `${path} L${x(n - 1).toFixed(1)} ${y(0)} L${x(0).toFixed(1)} ${y(0)} Z`

  const nearest = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || innerW <= 0) return null
    const rel = Math.min(Math.max(clientX - r.left - M.left, 0), innerW)
    return Math.round((rel / innerW) * (n - 1))
  }
  const onKey = (e: KeyboardEvent) => {
    const cur = active ?? n - 1
    const next = e.key === 'ArrowLeft' ? cur - 1 : e.key === 'ArrowRight' ? cur + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null
    if (next === null) return
    e.preventDefault()
    setActive(Math.min(n - 1, Math.max(0, next)))
  }
  const cur = active === null ? null : points[active]
  const ticks = [0, max / 2, max]
  const valueText = (i: number) => `${dayLabel(points[i].start)}: ${plural(points[i].count, 'question')}`

  return (
    <div
      ref={box}
      className="relative w-full select-none outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--color-focus)"
      role="slider"
      tabIndex={0}
      aria-label={`${C.volume.title}, ${unit === 'day' ? C.volume.unitDay : C.volume.unitWeek}. Use the left and right arrow keys to read each point.`}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={n - 1}
      aria-valuenow={active ?? n - 1}
      aria-valuetext={valueText(active ?? n - 1)}
      onKeyDown={onKey}
      onFocus={() => setActive((a) => a ?? n - 1)}
      onBlur={() => setActive(null)}
      onPointerMove={(e: PointerEvent) => setActive(nearest(e.clientX))}
      onPointerLeave={() => setActive(null)}
      style={{ height: H }}
    >
      {width > 0 && (
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} aria-hidden className="block max-w-full overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke="var(--color-slab)" strokeWidth={1} />
              <text x={M.left - 8} y={y(t) + 4} textAnchor="end" className="fill-dust font-mono" fontSize={11}>
                {t}
              </text>
            </g>
          ))}
          <line x1={M.left} x2={width - M.right} y1={y(0)} y2={y(0)} stroke="var(--color-rune)" strokeWidth={1} />
          <path d={area} fill="var(--color-violet)" opacity={0.1} />
          <path d={path} fill="none" stroke="var(--color-violet)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <text x={M.left} y={H - 6} textAnchor="start" className="fill-ash font-mono" fontSize={11}>
            {dayLabel(points[0].start)}
          </text>
          <text x={width - M.right} y={H - 6} textAnchor="end" className="fill-ash font-mono" fontSize={11}>
            {dayLabel(points[n - 1].start)}
          </text>
          {/* the end of the line is labelled directly; the rest lives in the tooltip and the table */}
          {active === null && (
            <g>
              <circle cx={x(n - 1)} cy={y(points[n - 1].count)} r={4} fill="var(--color-violet)" stroke="var(--color-crypt)" strokeWidth={2} />
              <text x={x(n - 1)} y={Math.max(M.top + 10, y(points[n - 1].count) - 10)} textAnchor="end" className="fill-bone font-mono" fontSize={11}>
                {points[n - 1].count}
              </text>
            </g>
          )}
          {cur && active !== null && (
            <g>
              <line x1={x(active)} x2={x(active)} y1={M.top} y2={y(0)} stroke="var(--color-ash)" strokeWidth={1} />
              <circle cx={x(active)} cy={y(cur.count)} r={4} fill="var(--color-violet)" stroke="var(--color-crypt)" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {cur && active !== null && width > 0 && (
        <div
          aria-hidden
          className="paper pointer-events-none absolute -translate-x-1/2 rounded-stamp border-2 border-ink px-2.5 py-1.5 font-mono text-void shadow-hard-sm"
          style={{
            // keep the chip right of the y axis labels; near the top it hangs below the point instead of clamping over the top tick
            left: Math.min(Math.max(x(active), M.left + 32), width - 56),
            top: y(cur.count) - 52 < 0 ? y(cur.count) + 12 : y(cur.count) - 52,
          }}
        >
          <span className="block text-body leading-none font-bold tabular-nums">{cur.count}</span>
          <span className="block text-micro uppercase tracking-label">{dayLabel(cur.start)}</span>
        </div>
      )}
    </div>
  )
}
