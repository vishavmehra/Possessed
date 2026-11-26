import type { CSSProperties } from 'react'
import { Check } from 'lucide-react'
import type { GhostProduct } from '@shared/graveyard'
import { GhostFigure } from './GhostFigure'
import type { GhostArt } from './ghostShapes'
import { STONE_BOX, stoneOutline, type StoneShape, type StoneSlot } from './graveyardLayout'
import { COPY } from './copy'

export interface GraveStoneProps {
  ghost: GhostProduct
  art: GhostArt
  slot: StoneSlot
  shape: StoneShape
  selected: boolean
  /** distance of this grave to the apparition, for the rise animation (cqw, cqh) */
  rise: { dx: number; dy: number }
  onChoose: () => void
}

/**
 * One grave: a headstone button with the name, the years and an engraved "never existed" line, a sleeping ghost
 * hovering over it, and a patch of earth that glows violet while the ghost is raised. The epitaph is read aloud
 * to assistive tech here and carved large on the headstone panel once the grave is chosen.
 */
export function GraveStone({ ghost, art, slot, shape, selected, rise, onChoose }: GraveStoneProps) {
  const mossStart = 8 + Math.round(shape.moss * 70)
  return (
    <li
      className="gy-plot"
      data-row={slot.row}
      data-selected={selected ? '' : undefined}
      style={{ '--x': slot.x, '--dxw': rise.dx, '--dyw': rise.dy, '--lean': `${shape.lean}deg` } as CSSProperties}
    >
      <button
        type="button"
        id={`gy-plot-${ghost.id}`}
        className="gy-plot__btn"
        aria-pressed={selected}
        aria-label={`${ghost.name}, ${ghost.era.replace('-', ' to ')}. ${ghost.epitaph} ${COPY.inventedLine}`}
        onClick={onChoose}
      >
        <span className="gy-plot__ghost" aria-hidden>
          <GhostFigure art={art} awake={false} className="gy-plot__ghost-art" />
        </span>
        <span className="gy-plot__earth" aria-hidden />
        <svg viewBox={`0 0 ${STONE_BOX.w} ${STONE_BOX.h}`} aria-hidden focusable="false" className="gy-stone" preserveAspectRatio="none">
          <path d={stoneOutline(shape.top)} fill="url(#gy-stone-face)" />
          <path d={stoneOutline(shape.top)} fill="none" stroke="url(#gy-stone-rim)" strokeWidth={2.2} />
          <path d={shape.crack} fill="none" className="stroke-ink/70" strokeWidth={1.1} strokeLinejoin="round" />
          <path d={`M${mossStart} ${STONE_BOX.h}q4 -9 9 -4q5 -8 10 0q6 -5 11 4Z`} className="fill-ecto/16" />
        </svg>
        <span className="gy-plot__text">
          <span className="gy-plot__name">{ghost.name}</span>
          <span className="gy-plot__era">{ghost.era.replace('-', ' - ')}</span>
          <span className="gy-plot__never">{COPY.stoneNever}</span>
        </span>
        {selected && (
          <span className="gy-plot__badge" aria-hidden>
            <Check size={12} strokeWidth={3} />
          </span>
        )}
      </button>
    </li>
  )
}
