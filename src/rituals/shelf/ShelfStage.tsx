/**
 * The séance table: the shelf photo laid on a dark table above four candles (one per seat).
 * Marking: tap or keyboard sight. Search: the real seeds light up as they are scanned. Review: a bracket per product.
 * Waking: the lights go down; in turn, each product glows on the shelf while it is named, then steps off it (leaving
 * its silhouette behind) and takes a seat in front of the shelf, above its candle, where it opens its eyes.
 */
import { useEffect, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { ImageUp } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { useReducedMotion } from '@/state/session'
import type { Box } from '@/engine/vision/types'
import { SHELF_MAX_PRODUCTS, type ShelfProduct } from '@/engine/shelf'
import type { Awoken } from './awaken'
import type { ShelfSeanceApi } from './useShelfSeance'
import { COPY } from './copy'

const pct = (v: number, of: number) => `${(v / of) * 100}%`
const boxStyle = (b: Box, w: number, h: number): CSSProperties => ({ left: pct(b.x, w), top: pct(b.y, h), width: pct(b.w, w), height: pct(b.h, h) })

type BoxState = 'pending' | 'confirmed' | 'rejected' | 'failed'
const boxState = (p: ShelfProduct): BoxState => (p.status === 'failed' && p.review !== 'rejected' ? 'failed' : p.review)

export function ShelfStage({ api, onPickFile, onDropFile }: { api: ShelfSeanceApi; onPickFile: () => void; onDropFile: (f: File) => void }) {
  const { phase, shelf, marks, products, cutouts, wake } = api
  const reduced = useReducedMotion()
  const [sight, setSight] = useState({ x: 0.5, y: 0.5 })
  const [dragging, setDragging] = useState(false)

  // seats: the products being woken, left to right, centred on the table; one candle under each seat
  const seated = phase.kind === 'waking' ? products.filter((p) => p.status === 'ready' && wake[p.id]) : []
  const seatLeft = (i: number) => `${((i + 0.5 + (SHELF_MAX_PRODUCTS - seated.length) / 2) / SHELF_MAX_PRODUCTS) * 100}%`
  const litCount = phase.kind === 'review' ? products.filter((p) => p.review === 'confirmed').length : phase.kind === 'marking' ? marks.length : 0
  const candles: Candle[] =
    phase.kind === 'waking'
      ? seated.map((p, i) => ({ left: seatLeft(i), lit: wake[p.id]?.status === 'awake' }))
      : Array.from({ length: SHELF_MAX_PRODUCTS }, (_, i) => ({ left: `${((i + 0.5) / SHELF_MAX_PRODUCTS) * 100}%`, lit: i < litCount }))

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files?.[0]
    if (f) onDropFile(f)
  }
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      setDragging(true)
    },
    onDragLeave: () => setDragging(false),
    onDrop,
  }

  const marking = phase.kind === 'marking'
  const onPlateClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!marking) return
    const r = e.currentTarget.getBoundingClientRect()
    api.addMark((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
  }
  const onPlateKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!marking || e.target !== e.currentTarget) return
    const step = e.shiftKey ? 0.08 : 0.02
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (move[e.key]) {
      e.preventDefault()
      const [dx, dy] = move[e.key]!
      setSight((s) => ({ x: Math.min(1, Math.max(0, s.x + dx)), y: Math.min(1, Math.max(0, s.y + dy)) }))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      api.addMark(sight.x, sight.y)
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && marks.length > 0) {
      e.preventDefault()
      api.removeMark(marks.length - 1)
    }
  }

  const scanDone = phase.kind === 'scanning' ? (phase.progress?.phase === 'prepare' ? phase.seeds.length : (phase.progress?.done ?? 0)) : 0

  return (
    <div className="sh-table" data-phase={phase.kind} data-dragging={dragging ? '' : undefined} {...(!shelf ? dropProps : {})}>
      <div className="sh-fit">
        {!shelf ? (
          <button type="button" className="sh-empty" onClick={onPickFile} disabled={phase.kind === 'loading'}>
            <ImageUp aria-hidden strokeWidth={1.75} className="size-9" />
            <span className="font-sans text-heading text-bone">{COPY.empty.drop}</span>
            <span className="font-mono text-label tracking-label text-ash uppercase">{COPY.empty.slot}</span>
          </button>
        ) : (
          <div
            className="sh-plate"
            style={{ '--ar': shelf.width / shelf.height } as CSSProperties}
            role={marking ? 'application' : 'img'}
            aria-roledescription={marking ? 'shelf photo' : undefined}
            aria-label={marking ? COPY.marking.stageHint : `${COPY.stageLabel}: ${shelf.isDemo ? 'the demo shelf' : 'your shelf photo'}`}
            aria-describedby={marking ? 'sh-keys' : undefined}
            tabIndex={marking ? 0 : undefined}
            onClick={onPlateClick}
            onKeyDown={onPlateKey}
            {...(phase.kind === 'marking' ? dropProps : {})}
          >
            <div className="sh-frame">
            <img src={shelf.url} alt="" draggable={false} className="sh-photo" />

            {marking && (
              <>
                <span className="sh-sight" aria-hidden style={{ left: `${sight.x * 100}%`, top: `${sight.y * 100}%` }} />
                {marks.map((m, i) => (
                  <button
                    key={`${m.x}-${m.y}`}
                    type="button"
                    className="sh-mark"
                    style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
                    aria-label={COPY.marking.removeMark(i + 1)}
                    onClick={(e) => {
                      e.stopPropagation()
                      api.removeMark(i)
                    }}
                  >
                    <span>{i + 1}</span>
                  </button>
                ))}
              </>
            )}

            {phase.kind === 'scanning' && (
              <div aria-hidden>
                {!reduced && <span className="sh-sweep" />}
                {phase.seeds.map((s, i) => (
                  <span key={s.id} className="sh-seed" data-tap={s.source === 'tap' ? '' : undefined} data-done={i < scanDone ? '' : undefined} style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }} />
                ))}
              </div>
            )}

            {phase.kind === 'review' &&
              products.map((p) => {
                const st = boxState(p)
                return (
                  <button
                    key={p.id}
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    className="sh-box"
                    data-state={st}
                    style={boxStyle(p.box, shelf.width, shelf.height)}
                    onClick={() => api.review({ type: p.status === 'ready' && p.review !== 'confirmed' ? 'confirm' : 'reject', id: p.id })}
                  >
                    <span className="sh-box__tag">{p.slot + 1}</span>
                  </button>
                )
              })}

            {seated.map((p) => {
              const s = wake[p.id]!
              if (p.status !== 'ready' || s.status === 'waiting' || s.status === 'failed' || !cutouts[p.id]) return null
              return <OnShelf key={p.id} gone={s.status === 'awake'} url={cutouts[p.id]!} style={boxStyle(p.cutoutBox, shelf.width, shelf.height)} />
            })}
            </div>

            {seated.map((p, i) => {
              const s = wake[p.id]!
              return (
                <div key={p.id} className="sh-seat" data-state={s.status} style={{ left: seatLeft(i) }} aria-hidden>
                  <span className="sh-seat__circle" />
                  {s.status === 'awake' && <Risen value={s.value} reduced={reduced} />}
                </div>
              )
            })}
            <Candles candles={candles} />
          </div>
        )}
      </div>
      {!shelf && <Candles candles={candles.map((c) => ({ lit: c.lit }))} />}
    </div>
  )
}

type Candle = { left?: string; lit: boolean }

/** Under the photo each candle stands at its seat position; on the empty table they stand in a row. */
function Candles({ candles }: { candles: Candle[] }) {
  return (
    <div className="sh-candles" aria-hidden>
      {candles.map((c, i) => (
        <span key={i} className="sh-candle" data-lit={c.lit ? '' : undefined} style={c.left ? { left: c.left } : undefined}>
          <span className="sh-candle__flame" />
        </span>
      ))}
    </div>
  )
}

/** On the shelf: lit and lifting while it is named, then only its dark silhouette once it has stepped off. */
function OnShelf({ gone, url, style }: { gone: boolean; url: string; style: CSSProperties }) {
  return (
    <div className="sh-stir" data-gone={gone ? '' : undefined} style={style} aria-hidden>
      {!gone && <span className="sh-stir__halo" />}
      <img src={url} alt="" draggable={false} />
    </div>
  )
}

/** Awake: the living creature in its seat, eyes opening a beat after it appears. */
function Risen({ value, reduced }: { value: Awoken; reduced: boolean }) {
  const [asleep, setAsleep] = useState(!reduced)
  useEffect(() => {
    if (!asleep) return
    const t = window.setTimeout(() => setAsleep(false), 700)
    return () => window.clearTimeout(t)
  }, [asleep])
  return (
    <div className="sh-risen">
      <CreatureThumb creature={value.creature} product={value.product} sleeping={asleep} />
    </div>
  )
}
