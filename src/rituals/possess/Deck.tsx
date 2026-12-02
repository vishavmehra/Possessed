/**
 * "Choose its spirit": the twelve PersonalityCards (+ the locked/unlocked Cursed deck), the recommendation and the
 * override note. Cards are toggle buttons; arrow keys move between them; a skip link jumps past all twelve.
 */
import { memo, useEffect, useId, useRef, type KeyboardEvent } from 'react'
import { Eye } from 'lucide-react'
import { PERSONALITY_LIST, cursedLockedReason, cursedUnlockProgress, getPersonality } from '@shared/personalities'
import type { Creature, PersonalityId } from '@shared/schemas'
import { PersonalityCard } from '@/cards/PersonalityCard'
import { SecretCardSlot } from '@/cards/SecretCardSlot'
import { Chip } from '@/components/ui/Chip'
import { StickerButton } from '@/components/ui/StickerButton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { useSecrets } from '@/state/secrets'
import { useReducedMotion } from '@/state/session'

/** memo: the twelve foil cards are the heaviest subtree; the studio re-renders on every voice/meter tick */
export const SpiritDeck = memo(function SpiritDeck({
  draft,
  recommended,
  showCursed,
  onShowCursed,
  created,
  onChoose,
  onLocked,
  onPreview,
  previewing = null,
  layout,
  quietTitle = false,
  className,
}: {
  draft: Creature
  recommended: PersonalityId
  showCursed: boolean
  onShowCursed: (on: boolean) => void
  /** creatures ever created; null while loading */
  created: number | null
  onChoose: (id: PersonalityId, cursed: boolean) => void
  onLocked: (reason: string) => void
  /** try a sealed Cursed look on the stage for a few seconds (never unlocks, never saves) */
  onPreview?: (id: PersonalityId) => void
  previewing?: PersonalityId | null
  /** rail = one vertical column (desktop left), carousel = horizontal snap row */
  layout: 'rail' | 'carousel'
  /** the title is already said by a surrounding heading (mobile accordion): keep it for screen readers only */
  quietTitle?: boolean
  className?: string
}) {
  const after = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)

  // arrive with the creature's own card in view (inside the rail only; the page never scrolls)
  useEffect(() => {
    const box = rail.current
    const el = box?.querySelector<HTMLElement>('button[aria-pressed="true"]')?.closest<HTMLElement>('[data-deck-card]')
    if (!box || !el) return
    if (layout === 'rail') box.scrollTop = el.offsetTop - 20
    else box.scrollLeft = el.offsetLeft - 16
  }, [layout])
  // keep the selected card in view after every selection and Cursed toggle ("nearest": only move when it is clipped)
  const reducedMotion = useReducedMotion()
  const selectedKey = `${draft.personalityCardId}|${draft.cursedVariant}|${showCursed}`
  const firstKey = useRef(selectedKey)
  useEffect(() => {
    if (firstKey.current === selectedKey) return
    firstKey.current = selectedKey
    const box = rail.current
    const el = box?.querySelector<HTMLElement>('button[aria-pressed="true"]')?.closest<HTMLElement>('[data-deck-card]') ?? box?.querySelector<HTMLElement>('[data-deck-card]')
    if (!box || !el) return
    const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth'
    if (layout === 'rail') {
      const top = el.offsetTop - 20
      const bottom = el.offsetTop + el.offsetHeight + 72 - box.clientHeight // clear the fade mask
      const to = box.scrollTop > top ? top : box.scrollTop < bottom ? bottom : null
      if (to !== null) box.scrollTo({ top: Math.max(0, to), behavior })
    } else {
      const left = el.offsetLeft - 16
      const right = el.offsetLeft + el.offsetWidth + 16 - box.clientWidth
      const to = box.scrollLeft > left ? left : box.scrollLeft < right ? right : null
      if (to !== null) box.scrollTo({ left: Math.max(0, to), behavior })
    }
  }, [selectedKey, layout, reducedMotion])
  const hasUnnamed = useSecrets((s) => s.unnamed)
  const switchId = useId()
  const progress = cursedUnlockProgress(created ?? 0)
  const unlocked = created !== null && progress.unlocked
  const locked = showCursed && !unlocked
  const reason = cursedLockedReason(created ?? 0)
  const overridden = draft.personalityCardId !== recommended
  const recName = getPersonality(recommended).name

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End']
    if (!keys.includes(e.key)) return
    const cards = [...e.currentTarget.querySelectorAll<HTMLElement>('button[aria-pressed]')]
    const i = cards.indexOf(document.activeElement as HTMLElement)
    if (i < 0) return
    e.preventDefault()
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? cards.length - 1 : i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)
    cards[(n + cards.length) % cards.length]?.focus()
  }

  return (
    <section aria-labelledby="spirit-deck-title" className={cn('flex min-h-0 flex-col gap-4', className)}>
      <div className="flex flex-col gap-3">
        <h2 id="spirit-deck-title" className={cn('font-sans text-heading leading-tight text-bone', quietTitle && 'sr-only')}>
          Choose its spirit
        </h2>
        {overridden ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-small text-ash">
              Overridden. Recommended: <span className="text-bone">{recName}</span>
            </p>
            <StickerButton size="md" variant="ghost" onClick={() => onChoose(recommended, false)}>
              Use recommended
            </StickerButton>
          </div>
        ) : (
          <p className="text-small text-ash">The spirit this product was made for. Pick another to override it.</p>
        )}
        <div className="flex items-center justify-between gap-3 rounded-control border border-slab bg-void/40 px-3 py-0.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-ecto">
          <label htmlFor={switchId} className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 text-small whitespace-nowrap text-bone">
            <Switch
              id={switchId}
              checked={showCursed}
              onCheckedChange={onShowCursed}
              aria-describedby={`${switchId}-progress`}
            />
            Cursed variants
          </label>
          <span id={`${switchId}-progress`} className={cn('font-mono text-label tabular-nums', unlocked ? 'text-blood' : 'text-dust')}>
            {created === null ? '…' : unlocked ? 'Unlocked' : `${progress.have} / ${progress.need}`}
          </span>
        </div>
        {showCursed && !unlocked && <p className="text-small text-ash">{reason}. Demo creatures do not count; deleting never takes progress away.</p>}
      </div>

      <a
        href="#possess-after-deck"
        onClick={(e) => {
          e.preventDefault()
          after.current?.focus()
        }}
        className="sr-only self-start rounded-control bg-bone px-3 py-2 text-small font-semibold text-void focus:not-sr-only focus:inline-flex focus:min-h-11 focus:items-center"
      >
        Skip personality deck
      </a>
      <div
        ref={rail}
        role="group"
        aria-label="Personality deck"
        onKeyDown={onKeyDown}
        className={cn(
          'relative min-h-0',
          layout === 'rail'
            ? 'flex snap-y snap-mandatory scroll-pt-5 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pt-5 pb-16 [mask-image:linear-gradient(to_bottom,black_calc(100%-72px),transparent)] [scrollbar-width:thin]'
            : '-mx-(--gutter) flex snap-x snap-mandatory scroll-px-(--gutter) gap-4 overflow-x-auto overscroll-x-contain px-(--gutter) pt-5 pb-4 [scrollbar-width:thin]',
        )}
      >
        {PERSONALITY_LIST.map((p, i) => {
          const selected = draft.personalityCardId === p.id && draft.cursedVariant === showCursed
          return (
            <div
              key={p.id}
              data-deck-card=""
              className={cn('relative shrink-0 snap-start', layout === 'carousel' && 'w-[min(15rem,62vw)]')}
              // a locked card selects nothing; say why (the card itself is aria-disabled)
              onClick={locked ? () => onLocked(reason) : undefined}
            >
              <PersonalityCard
                personality={p}
                index={i + 1}
                cursed={showCursed}
                locked={locked}
                lockedReason={reason}
                selected={selected}
                onSelect={(id) => onChoose(id, showCursed)}
                className="max-w-none"
              />
              {p.id === recommended && !showCursed && (
                <Chip tone="bone" variant="solid" size="sm" className="pointer-events-none absolute -top-2.5 left-3 z-[7] -rotate-3 font-mono text-micro uppercase tracking-label shadow-hard-sm">
                  Recommended
                </Chip>
              )}
              {locked && onPreview && (
                <StickerButton
                  size="md"
                  variant="ghost"
                  block
                  className="mt-2"
                  icon={<Eye size={16} strokeWidth={1.75} />}
                  loading={previewing === p.id}
                  loadingLabel="Previewing…"
                  aria-label={`Preview ${p.cursed.name} on the stage. It stays sealed`}
                  onClick={(e) => {
                    e.stopPropagation() // the wrapper's click explains the lock; this one previews
                    onPreview(p.id)
                  }}
                >
                  Preview {p.cursed.name}
                </StickerButton>
              )}
            </div>
          )
        })}
        {/* the secret thirteenth card: only once the hidden sequence has unlocked it, and never selectable */}
        {hasUnnamed && <SecretCardSlot language={draft.voiceConfig.language} layout={layout} />}
      </div>
      <div ref={after} id="possess-after-deck" tabIndex={-1} className="sr-only">
        End of personality deck
      </div>
    </section>
  )
})
