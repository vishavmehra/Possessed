import { hashString } from '@shared/personalities'

/**
 * Where things stand in the graveyard. Pure, so the field layout, the rise path and the stone shapes are testable.
 * Positions use the stage's container units: x in cqw (0..100 of the stage width), y in cqh.
 */

/** The moonlit spot where a raised ghost hangs, in front of the moon. */
export const APPARITION = { x: 66, y: 41 } as const

export type StoneRow = 'front' | 'back'

export interface StoneSlot {
  index: number
  row: StoneRow
  /** centre of the stone, cqw */
  x: number
}

/** Slots run left to right; neighbours alternate between the back and the front row so no two stones collide. */
export function layoutSlots(count: number): StoneSlot[] {
  return Array.from({ length: count }, (_, index) => ({
    index,
    row: index % 2 === 0 ? 'front' : 'back',
    x: Math.round(((index + 0.5) / count) * 1000) / 10,
  }))
}

/** Offset (cqw, cqh) from the apparition spot back to a grave: the start point of the rise animation. */
export function risePath(slot: StoneSlot, narrow: boolean): { dx: number; dy: number } {
  if (narrow) return { dx: 0, dy: 34 }
  return { dx: Math.round((slot.x - APPARITION.x) * 10) / 10, dy: slot.row === 'front' ? 38 : 26 }
}

export const STONE_TOPS = ['arch', 'ogee', 'gable', 'chamfer'] as const
export type StoneTop = (typeof STONE_TOPS)[number]

export interface StoneShape {
  top: StoneTop
  /** degrees, the stone has settled over the years */
  lean: number
  /** a crack from the top edge, as a stroke path in the 120x168 stone box */
  crack: string
  /** where the moss starts, 0..1 across the base */
  moss: number
}

export const STONE_BOX = { w: 120, h: 168 } as const

const OUTLINES: Record<StoneTop, string> = {
  arch: 'M8 168V56Q8 8 60 8Q112 8 112 56V168Z',
  ogee: 'M8 168V44Q8 32 22 26Q40 20 47 11Q53 4 60 4Q67 4 73 11Q80 20 98 26Q112 32 112 44V168Z',
  gable: 'M8 168V48L60 6L112 48V168Z',
  chamfer: 'M8 168V30L24 8H96L112 30V168Z',
}

export const stoneOutline = (top: StoneTop) => OUTLINES[top]

/** Same grave id, same stone. The first grave gets an arch so the default reads as a headstone at a glance. */
export function stoneFor(id: string, index = 0): StoneShape {
  const h = hashString(id)
  const top = index === 0 ? 'arch' : STONE_TOPS[h % STONE_TOPS.length]
  const lean = (((h >>> 3) % 7) - 3) * 0.7
  const x0 = 40 + ((h >>> 6) % 40)
  const crack = `M${x0} ${top === 'arch' ? 12 : 8}L${x0 + 6} 24L${x0 - 3} 36L${x0 + 5} 50L${x0 - 2} 60`
  return { top, lean: Math.round(lean * 10) / 10, crack, moss: ((h >>> 9) % 100) / 100 }
}
