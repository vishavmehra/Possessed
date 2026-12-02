import type { CSSProperties } from 'react'
import { Check } from 'lucide-react'
import { CURSED_UNLOCK_COUNT, getPersonality, PERSONALITY_LIST, type CardFacePreset, type CardPattern } from '@shared/personalities'
import type { PersonalityId } from '@shared/schemas'
import { useSfx } from '@/engine/audio'
import { Stamp } from '@/components/ui/Stamp'
import { cn } from '@/lib/utils'
import { HoloCard, type HoloRarity } from './HoloCard'
import { ArchetypeGlyph } from './glyphs'

/**
 * PersonalityCard — one of the twelve collectible cards, rendered from `@shared/personalities`.
 * Identity without reading: archetype glyph + pattern + palette + foil. Toggle semantics (aria-pressed).
 * `cursed` shows the rare Cursed variant; `locked` greys it out with the unlock rule.
 *
 *   <PersonalityCard personality="dramatic-diva" index={1} selected={id === 'dramatic-diva'} onSelect={setId} />
 */
export interface PersonalityCardProps {
  /** one of the twelve (preset or id) or any card face, e.g. the secret relic */
  personality: CardFacePreset | PersonalityId
  selected?: boolean
  cursed?: boolean
  locked?: boolean
  lockedReason?: string
  onSelect?: (id: PersonalityId) => void
  /** a card that is pressed but never chosen (a relic): plain button, no aria-pressed, no selection state */
  onPress?: () => void
  /** replace the paper rarity tag and the blood stamp (default: the rarity name and "Cursed") */
  labels?: { tag?: string; stamp?: string }
  /** deck position 1..13, printed as "No. 01" */
  index?: number
  gyro?: boolean
  /** play the card-flip sfx on select (respects mute) */
  sound?: boolean
  className?: string
}

const RARITY_LABEL: Record<string, string> = { common: 'Common', rare: 'Rare', mythic: 'Mythic', cursed: 'Cursed' }
const STAT_KEYS = [
  ['drama', 'DRA'],
  ['sass', 'SAS'],
  ['energy', 'ENG'],
  ['spookiness', 'SPK'],
] as const

function patternCss(p: CardPattern, a: string, b: string): string {
  const A = `color-mix(in oklab, ${a} 40%, transparent)`
  const B = `color-mix(in oklab, ${b} 32%, transparent)`
  switch (p) {
    case 'stripes':
      return `repeating-linear-gradient(135deg, ${A} 0 7px, transparent 7px 17px)`
    case 'dots':
      return `radial-gradient(${A} 1.7px, transparent 2.3px) 0 0 / 13px 13px, radial-gradient(${B} 1.2px, transparent 1.8px) 6.5px 6.5px / 13px 13px`
    case 'waves':
      return `repeating-radial-gradient(circle at 50% 118%, ${A} 0 2px, transparent 2px 13px)`
    case 'checker':
      return `conic-gradient(${A} 25%, transparent 0 50%, ${A} 0 75%, transparent 0) 0 0 / 18px 18px`
    case 'sigils':
      return `repeating-linear-gradient(45deg, ${A} 0 1px, transparent 1px 11px), repeating-linear-gradient(-45deg, ${B} 0 1px, transparent 1px 11px)`
    case 'stars':
      return `radial-gradient(${A} 1.5px, transparent 1.9px) 0 0 / 22px 22px, radial-gradient(${B} 1px, transparent 1.5px) 11px 7px / 17px 17px, radial-gradient(${A} 0.9px, transparent 1.3px) 5px 14px / 29px 29px`
  }
}

export function PersonalityCard({ personality, selected, cursed, locked, lockedReason, onSelect, onPress, labels, index, gyro, sound = true, className }: PersonalityCardProps) {
  const p = typeof personality === 'string' ? getPersonality(personality) : personality
  const play = useSfx()
  const name = cursed ? p.cursed.name : p.name
  const tagline = cursed ? p.cursed.tagline : p.tagline
  const [primary, secondary, deep] = cursed ? [p.cursed.palette[0], p.cursed.palette[2], p.cursed.palette[1]] : p.card.palette
  const rarity: HoloRarity = cursed ? 'cursed' : p.rarity
  const stats = STAT_KEYS.map(([k, short]) => ({ k, short, v: Math.round(p.stats[k] ?? 0) }))
  const lockText = locked ? (lockedReason ?? `Unlocks after ${CURSED_UNLOCK_COUNT} creatures`) : undefined
  const tag = labels?.tag ?? RARITY_LABEL[rarity]
  // WCAG 2.5.3 Label in Name: the accessible name carries the face's visible text whole and in drawing order (number, tag,
  // eye and mouth style, stamp, name, tagline, stat abbreviations, lock reason). It keeps "Name, Tag personality." in front
  // (the e2e journeys and screen-reader users find a card by its name) and spells the stats out after the visible run.
  const shown = [
    `No. ${String(index ?? 0).padStart(2, '0')}`,
    tag,
    `${p.animation.eyeStyle} eyes · ${p.animation.mouthStyle}`,
    cursed && (labels?.stamp ?? 'Cursed'),
    name,
    tagline.replace(/[.!?]+$/, ''),
    stats.map((s) => `${s.short} ${s.v}`).join(' '),
    lockText,
  ]
    .filter(Boolean)
    .join(', ')
  const label = `${name}, ${tag} personality. ${shown}. ${stats.map((s) => `${s.k} ${s.v}`).join(', ')}.${lockText ? ' Locked.' : ''}`

  return (
    <HoloCard
      onClick={
        onSelect
          ? () => {
              if (sound) play(selected ? 'cardFlip' : 'holoShimmer', { intensity: 0.6 })
              onSelect(p.id as PersonalityId)
            }
          : onPress
            ? () => {
                if (sound) play('holoShimmer', { intensity: 0.5 })
                onPress()
              }
            : undefined
      }
      aria-pressed={onSelect ? Boolean(selected) : undefined}
      aria-label={label}
      accent={primary}
      foil={p.card.foil}
      rarity={rarity}
      selected={selected}
      locked={locked}
      lockedReason={lockText}
      gyro={gyro}
      badge={
        selected ? (
          <span className="grid size-8 rotate-6 place-items-center rounded-sticker border-2 border-ink bg-violet text-void shadow-[2px_2px_0_0_var(--color-bone)]">
            <Check className="size-4" strokeWidth={3} />
          </span>
        ) : undefined
      }
      className={cn('max-w-72', className)}
    >
      <span className="flex aspect-[5/7] flex-col" aria-hidden>
        <span
          className="relative mx-2.5 mt-2.5 grid flex-[1.2] place-items-center overflow-hidden rounded-[13px] border-2 border-ink"
          style={{ background: `${patternCss(p.card.pattern, primary, secondary)}, ${deep}` }}
        >
          <span className="absolute top-2 left-2 rounded-[3px] bg-void/75 px-1.5 py-0.5 font-mono text-micro leading-none font-bold text-bone">No. {String(index ?? 0).padStart(2, '0')}</span>{' '}
          {/* the {' '} text nodes between the face's parts keep its words apart: axe's Label-in-Name check joins sibling text with no separator */}
          <span className="paper absolute top-2 right-2 rounded-[3px] border border-ink px-1.5 py-0.5 font-mono text-[0.625rem] font-bold uppercase leading-none tracking-[0.12em] text-void">
            {labels?.tag ?? RARITY_LABEL[rarity]}
          </span>{' '}
          <span className="text-bone" style={{ filter: `drop-shadow(3px 3px 0 ${primary})` } as CSSProperties}>
            <ArchetypeGlyph name={p.archetypeGlyph} size={72} strokeWidth={1.5} />
          </span>{' '}
          <span className="absolute bottom-2 left-2 rounded-[3px] bg-void/75 px-1.5 py-0.5 font-mono text-[0.625rem] leading-none uppercase tracking-[0.1em] text-bone/90">
            {p.animation.eyeStyle} eyes · {p.animation.mouthStyle}
          </span>{' '}
          {cursed && (
            <span className="absolute right-2 bottom-8">
              <Stamp tone="blood" rotate={-8}>
                {labels?.stamp ?? 'Cursed'}
              </Stamp>
            </span>
          )}
        </span>{' '}

        <span className="block px-3.5 pt-3">
          <span className="block font-display text-[1.0625rem] leading-tight font-semibold text-bone">{name}</span>{' '}
          <span className="mt-1 line-clamp-2 block text-[0.8125rem] leading-snug text-ash">{tagline}</span>
        </span>{' '}

        <span className="mt-auto grid grid-cols-4 gap-2 px-3.5 pt-2 pb-3.5">
          {stats.map((s) => (
            <span key={s.k} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between font-mono text-[0.6875rem] leading-none">
                <span className="text-dust">{s.short}</span>{' '}
                <span className="text-bone tabular-nums">{s.v}</span>
              </span>
              <span className="block h-1.5 overflow-hidden rounded-pill bg-slab">
                <span className="block h-full origin-left rounded-pill" style={{ width: `${s.v}%`, background: primary }} />
              </span>{' '}
            </span>
          ))}
        </span>
      </span>
    </HoloCard>
  )
}

/** The full deck in canonical order. Single-select; cursed variants shown when `cursedUnlocked`. */
export function PersonalityDeck({
  value,
  onChange,
  cursedUnlocked = false,
  showCursed = false,
  className,
}: {
  value: PersonalityId | null
  onChange: (id: PersonalityId) => void
  cursedUnlocked?: boolean
  showCursed?: boolean
  className?: string
}) {
  return (
    <div role="group" aria-label="Personality deck" className={cn('grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4', className)}>
      {PERSONALITY_LIST.map((p, i) => (
        <PersonalityCard
          key={p.id}
          personality={p}
          index={i + 1}
          selected={value === p.id}
          cursed={showCursed}
          locked={showCursed && !cursedUnlocked}
          onSelect={onChange}
        />
      ))}
    </div>
  )
}
