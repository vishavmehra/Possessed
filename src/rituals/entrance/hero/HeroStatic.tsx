import type { ReactNode, RefObject } from 'react'
import { ArrowRight, WifiOff } from 'lucide-react'
import { StickerLink } from '@/components/ui/StickerButton'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { VisuallyHidden } from '@/components/ui/VisuallyHidden'
import { cn } from '@/lib/utils'
import { COPY } from '../copy'
import { JudgesPathLink } from '../JudgesPathLink'
import { HERO } from '../heroSpecimen'
import { CssDoor, type CssDoorHandle } from '../door/CssDoor'
import { SoundChip } from './SoundChip'
import { SpecimenLabel } from './SpecimenLabel'

export interface HeroSlots {
  /** full stage, behind the door rig (GLB canvas) */
  backdrop: HTMLDivElement | null
  /** creature box inside the doorway (between portal and leaves) */
  creature: HTMLDivElement | null
  /** above the leaves, same box as the doorway (caption bubble) */
  overlay: HTMLDivElement | null
  /** stage corner (loader / live error) */
  status: HTMLDivElement | null
  /** mobile caption spot (top left of the stage) */
  caption: HTMLDivElement | null
}

export type IntroPhase = 'waiting' | 'playing' | 'done'

/**
 * Everything that must be on screen at first contentful paint: wordmark, h1, sub copy, both CTAs, the static
 * creature portrait in a CSS doorway. No canvas, no three, no gsap (docs/10 §2.2).
 */
export function HeroStatic({
  phase,
  doorOpen,
  doorMode,
  portraitHidden,
  doorHandle,
  slots,
  online,
  onSkip,
  spider,
}: {
  phase: IntroPhase
  doorOpen: boolean
  doorMode: 'css' | 'glb'
  portraitHidden: boolean
  doorHandle: RefObject<CssDoorHandle>
  slots: RefObject<HeroSlots>
  online: boolean
  onSkip: () => void
  /** the lazy spider (a full-window layer portalled to <body>; mounted here so it follows the hero's lifecycle) */
  spider?: ReactNode
}) {
  const s = slots.current
  const running = phase !== 'done'

  return (
    <section aria-labelledby="entrance-title" className="entrance-hero relative isolate flex min-h-dvh flex-col overflow-x-clip lg:block">
      {/* wordmark (the shell keeps the session toggles top right) */}
      <p className="absolute top-4 left-(--gutter) z-(--z-hud) flex h-11 items-center gap-2.5 text-ecto lg:top-7">
        <Sigil name="mark" size={28} strokeWidth={1.6} />
        <span className="font-mono text-label font-bold tracking-[0.32em] text-bone uppercase">{COPY.wordmark}</span>
      </p>
      {running && (
        <button
          type="button"
          onClick={onSkip}
          className="absolute top-[4.25rem] left-(--gutter) z-(--z-hud) inline-flex min-h-11 items-center gap-2 rounded-pill border-2 border-rune bg-crypt/80 px-4 font-mono text-label font-bold text-ash uppercase tracking-label backdrop-blur-sm transition-colors hover:border-bone hover:text-bone lg:top-[5.5rem]"
        >
          {COPY.skipIntro}
          <kbd aria-hidden className="font-mono text-micro text-dust">
            Esc
          </kbd>
        </button>
      )}

      {/* COPY: the huge line overlaps the stage edge; the creature stays pokeable through it */}
      <div className="pointer-events-none relative z-(--z-hud) -mt-16 flex flex-col px-(--gutter) pb-10 lg:mt-0 lg:min-h-dvh lg:max-w-[62rem] lg:justify-center lg:pt-24 lg:pb-24 [&>:not(h1)]:pointer-events-auto">
        <h1 id="entrance-title" data-silk-anchor data-silk-avoid className="pointer-events-none font-display text-[clamp(2.6rem,11.2vw,3.25rem)] leading-[0.94] font-[760] tracking-[-0.035em] text-bone lg:text-[clamp(3rem,min(1.15rem+6.4vw,12.5vh),5.25rem)]">
          {COPY.h1Lines.map((line, i) => (
            <span key={line} className={cn('block', i === 2 && 'text-violet')}>
              {line}
            </span>
          ))}
        </h1>
        <p data-silk-avoid className="mt-5 max-w-[46ch] text-body text-ash lg:mt-8 lg:text-lead">{COPY.sub}</p>
        {/* offline: said before the CTAs, so it is in the first viewport on phones too */}
        {!online && (
          <p role="status" className="mt-4 flex max-w-[46ch] items-start gap-2.5 rounded-panel border-2 border-candy/60 bg-crypt px-4 py-3 text-small text-bone">
            <WifiOff aria-hidden className="mt-0.5 size-4 shrink-0 text-candy" strokeWidth={1.75} />
            {COPY.offline}
          </p>
        )}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:mt-9 lg:gap-4">
          <StickerLink
            to="/summon"
            data-silk-anchor
            data-silk-avoid
            size="lg"
            className="entrance-cta-ring w-full sm:w-auto"
            icon={<Sigil name="summon" size={22} />}
          >
            {COPY.primaryCta}
          </StickerLink>
          <StickerLink
            to="/crypt"
            data-silk-anchor
            variant="secondary"
            size="lg"
            className="w-full sm:w-auto"
            aria-describedby="entrance-crypt-hint"
            trailingIcon={<ArrowRight aria-hidden className="size-5" strokeWidth={1.75} />}
          >
            {COPY.secondaryCta}
          </StickerLink>
        </div>
        <p id="entrance-crypt-hint" data-silk-avoid className="mt-3 font-mono text-label text-ash uppercase tracking-label">
          {COPY.secondaryHint}
        </p>
        {/* opt-in guided run: desktop only here (the phone fold is spoken for); the closing band offers it everywhere */}
        {/* the ticket link and the sound chip share one quiet row on desktop; on phones only the chip is shown (closer to the fold) */}
        <div className="mt-4 flex flex-wrap items-center gap-3 lg:mt-7">
          <JudgesPathLink className="hidden lg:flex" hintVisible={false} />
          <SoundChip />
        </div>
      </div>

      {/* STAGE: the doorway and the creature in it */}
      <div className="entrance-hero__stage relative order-first h-[44dvh] min-h-[340px] w-full lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[64%] xl:w-[62%]">
        <div
          ref={(el) => {
            s.backdrop = el
          }}
          className="absolute inset-0"
        />
        <CssDoor
          open={doorOpen}
          mode={doorMode}
          handle={doorHandle}
          overlay={
            <div
              ref={(el) => {
                s.overlay = el
              }}
              className="absolute inset-0"
            />
          }
        >
          <div className="hero-creature" data-silk-avoid>
            <img
              src={HERO.cutout}
              width={HERO.size.w}
              height={HERO.size.h}
              alt=""
              fetchPriority="high"
              decoding="async"
              draggable={false}
              className="hero-portrait"
              style={{ opacity: portraitHidden ? 0 : 1 }}
            />
            <div
              ref={(el) => {
                s.creature = el
              }}
              className="absolute inset-0"
            />
          </div>
        </CssDoor>
        <VisuallyHidden>{COPY.sceneText}</VisuallyHidden>
        <div
          ref={(el) => {
            s.status = el
          }}
          className="absolute right-(--gutter) bottom-4 z-(--z-panel) lg:top-24 lg:right-10 lg:bottom-auto"
        />
        <div
          ref={(el) => {
            s.caption = el
          }}
          className="absolute top-[4rem] left-(--gutter) z-(--z-panel) w-[min(9rem,38vw)] lg:hidden"
        />
        <SpecimenLabel />
      </div>

      {/* mobile: the hero is a demo specimen, so it carries the DemoTag (desktop shows the taped specimen label) */}
      <p className="absolute top-[4.5rem] right-(--gutter) z-(--z-panel) flex flex-col items-end gap-1.5 font-mono text-micro text-ash uppercase tracking-label lg:hidden">
        <DemoTag />
        <span className="max-w-[5.5rem] text-right leading-tight">{COPY.specimen.number}</span>
      </p>

      {spider}
    </section>
  )
}
