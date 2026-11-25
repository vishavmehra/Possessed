/**
 * Seat geometry. The table always has FOUR slots on one arc (chairs render to four, except beside a centred trio);
 * seated creatures take the slots listed by `occupantSlots`, the rest are empty chairs. Pure, percent-of-container
 * units, no DOM.
 */
export const SLOT_COUNT = 4
/** centre x of each slot, percent of the stage width (symmetric about 50, wide enough for two idle seats side by side) */
export const SLOT_X = [13.4, 37.6, 62.4, 86.6] as const
/** with exactly three seated the trio is centred (symmetric arc); the fourth chair has no room and is not drawn */
export const TRIO_X = [21, 50, 79] as const
/** the stage is always 8:5 (aspect-ratio in TableStage) */
export const STAGE_ASPECT = 1.6
/** seat width at scale 1, percent of the stage width */
export const SEAT_W = 24
export const ACTIVE_SCALE = 1.1
export const IDLE_SCALE = 0.86
export const DIM_OPACITY = 0.85
/** seat height / seat width (the creature box aspect) */
export const SEAT_ASPECT = 1.25

/** Which slots seated creatures occupy: centred for 2; for 3 the slot ids stay 0..2 but `seatX` centres them. */
export function occupantSlots(count: number): number[] {
  if (count <= 0) return []
  if (count === 1) return [1]
  if (count === 2) return [1, 2]
  if (count === 3) return [0, 1, 2]
  return [0, 1, 2, 3]
}

export function emptySlots(count: number): number[] {
  const taken = new Set(occupantSlots(Math.min(count, SLOT_COUNT)))
  return Array.from({ length: SLOT_COUNT }, (_, i) => i).filter((i) => !taken.has(i))
}

/** Empty chairs that are actually drawn: none beside a centred trio (no room, the header action still seats a fourth). */
export const visibleEmptySlots = (count: number): number[] => (count === 3 ? [] : emptySlots(count))

/** centre x of the i-th seated creature: the trio is centred, otherwise the slot's x */
export const seatX = (count: number, i: number): number => (count === 3 ? TRIO_X[i]! : SLOT_X[occupantSlots(count)[i]!]!)

export interface SeatPlacement {
  id: string
  slot: number
  /** centre x, percent of stage width */
  x: number
  /** y of the feet, percent of stage height */
  y: number
  /** seat width at scale 1, percent of stage width */
  w: number
  scale: number
  /** stacking order inside the creature layer (behind the table) */
  z: number
  opacity: number
  /** which side the speech bubble leans to so it never clips */
  align: 'left' | 'center' | 'right'
}

/** Feet height: a symmetric arc. The middle sits further back (higher) than both ends, by the same amount. */
export const FEET_MID = 69
export const FEET_END = 76
export const feetY = (x: number): number => FEET_MID + (FEET_END - FEET_MID) * Math.min(1, Math.abs(x - 50) / 37)

export function seatLayout(ids: readonly string[], activeId: string | null): SeatPlacement[] {
  const slots = occupantSlots(ids.length)
  const hasActive = activeId !== null && ids.includes(activeId)
  const seated = ids.slice(0, SLOT_COUNT)
  return seated.map((id, i) => {
    const slot = slots[i]!
    const x = seatX(seated.length, i)
    const active = hasActive && id === activeId
    return {
      id,
      slot,
      x,
      y: feetY(x),
      w: SEAT_W,
      scale: !hasActive ? 1 : active ? ACTIVE_SCALE : IDLE_SCALE,
      z: active ? 3 : 1,
      opacity: !hasActive || active ? 1 : DIM_OPACITY,
      align: x < 30 ? 'left' : x > 70 ? 'right' : 'center',
    }
  })
}

export const emptyChairLayout = (slot: number): { slot: number; x: number; y: number; w: number } => ({ slot, x: SLOT_X[slot]!, y: feetY(SLOT_X[slot]!), w: SEAT_W })

/** Bounding box in percent of the stage. `aspect` = stage width / stage height. */
export function seatBox(p: Pick<SeatPlacement, 'x' | 'y' | 'w' | 'scale'>, aspect: number): { l: number; r: number; t: number; b: number } {
  const w = p.w * p.scale
  const h = (w * SEAT_ASPECT) / aspect
  return { l: p.x - w / 2, r: p.x + w / 2, t: p.y - h, b: p.y }
}

/**
 * The real box on screen, in percent of the stage (the stage is 8:5 and a seat is `w * SEAT_ASPECT` stage widths tall,
 * see `SeatSlot`). `seatBox` above is the older, smaller estimate that pure.test.ts pins; this is what is drawn.
 */
export function seatRect(p: Pick<SeatPlacement, 'x' | 'y' | 'w' | 'scale'>): { l: number; r: number; t: number; b: number } {
  const w = p.w * p.scale
  return { l: p.x - w / 2, r: p.x + w / 2, t: p.y - w * SEAT_ASPECT * STAGE_ASPECT, b: p.y }
}

/** Which way a reaction sticker hangs off a seat: outward (away from the table centre), but inward on a seat at the stage edge. */
export function popSide(align: SeatPlacement['align'], x: number): 'left' | 'right' {
  if (align === 'left') return 'right'
  if (align === 'right') return 'left'
  return x < 50 ? 'left' : 'right'
}

/** -1..1: where the speaker sits relative to the table centre (the candle leans toward it). */
export const leanFor = (x: number | null): number => (x === null ? 0 : Math.max(-1, Math.min(1, (x - 50) / 37)))

/**
 * The place cards lie in ONE row on the table's front lip (percent of the stage height), below every seat's feet, so a card never
 * covers a product's label or base and the candle's flame (about 66 to 78 percent) stays clear above the middle card.
 */
export const CARD_TOP = 84
/** distance from a seat's feet (percent of stage height) to the card row, in container-width units (the stage is 8:5, so 1% of its height is 0.625cqw) */
export const cardGapCqw = (feetPct: number): number => Math.max(0.6, (CARD_TOP - feetPct) * (100 / STAGE_ASPECT / 100))

/**
 * Reaction sticker anchor, in percent of the (unscaled) seat box. The sticker hangs off the shoulder: its inner edge starts
 * at POP_INNER of the seat width (the product and face live in the middle of the box) and its foot sits at POP_BOTTOM of the
 * seat height (the head-room band above a listening figure, which is drawn at IDLE_SCALE).
 */
export const POP_INNER = 76
export const POP_BOTTOM = 82
/** widest a sticker gets (max-w-[9.5rem]) in CSS px */
export const POP_MAX_PX = 152

/** Horizontal extent of a sticker in percent of the stage width, for a stage `stageWidthPx` wide. */
export function popSpan(p: Pick<SeatPlacement, 'x' | 'w'>, side: 'left' | 'right', stageWidthPx: number): { l: number; r: number } {
  const left = p.x - p.w / 2
  const span = (POP_MAX_PX / stageWidthPx) * 100
  if (side === 'right') {
    const inner = left + (p.w * POP_INNER) / 100
    return { l: inner, r: inner + span }
  }
  const inner = left + (p.w * (100 - POP_INNER)) / 100
  return { l: inner - span, r: inner }
}
