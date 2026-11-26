import { useEffect, useRef } from 'react'
import { motion, useAnimate } from 'motion/react'
import { Check, RefreshCw, TriangleAlert } from 'lucide-react'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { DemoTag, GlitchText, Panel, RitualLoader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Stamp, StickerButton, StickerLink, Textarea, ToggleGroup, ToggleGroupItem, VisuallyHidden } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/state/session'
import type { BrandDraft } from '../brandDraft'
import { AskCreature } from './AskCreature'
import { TemptationLedger } from './TemptationLedger'
import { BrandPlate, EndCardPreview } from './EndCardPreview'
import { HighlightedLine, VerdictList } from './PreviewParts'
import { STRIKE_MS, type CheckMode, type PreviewState } from './usePreview'

/**
 * The stage, in two blocks so the signature moment is always in view.
 *
 *  PRIMARY (never scrolls away): the creature, what it would say, and the "Try a line" box directly under it.
 *  When a line turns from clean to flagged, the original sentence is shown struck through for a beat, then the
 *  rewrite swaps in with the glitch and the creature flinches. You type, you watch, nothing moves off screen.
 *
 *  SECONDARY (scrolls beneath it): who is speaking, the line as written with its flags, the verdict, the end
 *  card and the Ask test.
 *
 * `aside` is the sticky desktop column (only the secondary block scrolls), `top` the tablet strip, `sheet` the
 * mobile bottom sheet (the primary block sits at the top; a line picked from the ledger scrolls it back into view).
 */
export function PreviewStage({ draft, preview, onAddFact, onBan, layout, bound = false }: { draft: BrandDraft; preview: PreviewState; onAddFact: () => void; onBan?: (phrase: string) => void; layout: 'aside' | 'top' | 'sheet'; bound?: boolean }) {
  const { subject, subjects } = preview
  const reduced = useReducedMotion()
  const primaryRef = useRef<HTMLDivElement>(null)
  const [flinchRef, animateFlinch] = useAnimate<HTMLDivElement>()
  const [squashRef, animateSquash] = useAnimate<HTMLDivElement>()
  // the rewrite lands with a flinch: the note jolts as the creature is poked (reduced motion: no movement)
  useEffect(() => {
    if (!preview.pokeKey || reduced || !flinchRef.current) return
    void animateFlinch(flinchRef.current, { x: [0, -9, 7, -4, 0], rotate: [0, -2.5, 1.5, -0.5, 0] }, { duration: 0.38, ease: 'easeOut' })
    if (squashRef.current) void animateSquash(squashRef.current, { scaleY: [1, 0.9, 1.05, 1], scaleX: [1, 1.07, 0.97, 1] }, { duration: 0.45, ease: 'easeOut' })
  }, [preview.pokeKey, reduced, animateFlinch, flinchRef, animateSquash, squashRef])
  const aside = layout === 'aside'
  const sheet = layout === 'sheet'
  // a line picked from the ledger plays in the stage: where the stage can scroll away (sheet, tablet), bring it back first
  const tryLine = (line: string) => {
    preview.setTyped(line)
    if (!aside) primaryRef.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }

  if (!preview.cryptReady && subjects.length === 0) {
    return (
      <Panel variant="inset">
        <RitualLoader layout="inline" size="sm" label="Waking the Crypt…" />
      </Panel>
    )
  }

  const hideWritten = preview.usingSample && !preview.flagged && !preview.failed
  const rewriting = preview.struck !== null

  return (
    <section aria-label="Live preview" className={cn('flex flex-col gap-5', aside && 'min-h-0 flex-1')}>
      <p role="status" className="sr-only">
        {preview.spoken}
      </p>

      {/* PRIMARY */}
      <div ref={primaryRef} className="shrink-0 scroll-mt-4">
      <Panel variant="inset" data-stage-primary className={cn('relative flex flex-col gap-4', sheet && 'bg-void')}>
        {subject?.creature.isDemo && <DemoTag label="Demo creature" title="Demo creature from the seeded Crypt" className="absolute top-3 left-3 z-(--z-fx)" />}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
          {subject ? (
            <div ref={squashRef} style={{ transformOrigin: '50% 90%' }} className={cn('relative shrink-0', sheet ? 'pointer-events-none -mt-2 -ml-2 h-36 w-24' : 'pointer-events-none -mt-8 -mb-14 -ml-6 h-80 w-52')}>
              <CreatureThumb creature={subject.creature} product={subject.product} pokeKey={preview.pokeKey} />
              {bound && (
                // the seal: pressed onto the creature when the contract is saved, with the name it is bound to
                <span className="pointer-events-none absolute bottom-20 left-1/2 z-(--z-fx) flex -translate-x-1/2 -rotate-8 flex-col items-center gap-0.5 rounded-sticker border-[3px] border-bone bg-void px-3 pt-1.5 pb-2 shadow-hard">
                  <Stamp tone="ecto" size="lg" rotate={0} animate>Bound</Stamp>
                  <span className="max-w-36 truncate font-mono text-micro uppercase tracking-label text-bone">to {draft.name.trim() || 'this brand'}</span>
                </span>
              )}
            </div>
          ) : (
            <div className="grid h-40 w-32 place-items-center rounded-card border-2 border-dashed border-rune text-center">
              <span className="px-2 font-mono text-micro uppercase text-dust">No creature</span>
            </div>
          )}

          <div ref={flinchRef} className="mt-4 self-start">
          <Panel as="figure" variant="specimen" tape="tl" annotation="What it would say" padding="md">
            <figcaption className="sr-only">{subject ? `${subject.creature.name} would say:` : 'The line would read:'}</figcaption>
            {preview.failed ? (
              <p className="text-body text-void">The checker stopped, so nothing is approved yet.</p>
            ) : rewriting || preview.flagged ? (
              // one GlitchText from the strike-through to the rewrite, so the swap between them is the glitch
              <GlitchText as="p" className={cn('block text-body leading-snug break-words', rewriting ? 'text-void/70 line-through decoration-2' : 'text-void')} text={preview.bubbleText} />
            ) : preview.bubbleText ? (
              <p className="text-body leading-snug break-words text-void">{preview.bubbleText}</p>
            ) : (
              <p className="text-body text-void/70">Nothing to say yet.</p>
            )}
            {preview.flagged && !preview.failed && (
              <p className="mt-2 font-mono text-micro font-bold uppercase tracking-label text-void">{rewriting ? 'The guardrail is rewriting this' : 'Guardrail rewrote this'}</p>
            )}
            {rewriting && !reduced && (
              // the real hold before the rewrite lands, drawn as it runs
              <motion.span aria-hidden key={preview.struck} className="mt-1.5 block h-1 origin-left rounded-pill bg-void/70" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: STRIKE_MS / 1000, ease: 'linear' }} />
            )}
            {subject && (
              <p className="mt-2 font-mono text-micro uppercase tracking-label text-void/70">{subject.creature.name}</p>
            )}
          </Panel>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
            <label htmlFor="brand-try-line" className="shrink-0 font-sans text-small font-semibold text-bone">
              Try a line
            </label>
            {preview.summary && (
              <p aria-hidden className={cn('flex items-center gap-1.5 text-right font-mono text-micro uppercase tracking-label', preview.flagged || preview.failed ? 'text-candy' : 'text-ecto')}>
                {preview.flagged || preview.failed ? <TriangleAlert className="size-3.5 shrink-0" strokeWidth={2} /> : <Check className="size-3.5 shrink-0" strokeWidth={2.5} />}
                {preview.usingSample && !preview.failed ? `Sample line: ${preview.summary}` : preview.summary}
              </p>
            )}
          </div>
          <Textarea id="brand-try-line" value={preview.typed} maxLength={500} rows={2} placeholder="Type a line to test it." onChange={(e) => preview.setTyped(e.target.value)} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <ToggleGroup type="single" value={preview.mode} aria-label="Check the line as" onValueChange={(v) => v && preview.setMode(v as CheckMode)}>
              <ToggleGroupItem value="marketing" className="coarse:min-h-11">
                Marketing copy
              </ToggleGroupItem>
              <ToggleGroupItem value="reply" className="coarse:min-h-11">
                Live reply
              </ToggleGroupItem>
            </ToggleGroup>
            <StickerButton variant="ghost" size="sm" className="coarse:min-h-11" icon={<RefreshCw strokeWidth={2} />} onClick={preview.nextSample} disabled={!subject} disabledReason="Summon a creature first">
              Another sample line
              <VisuallyHidden> from the creature</VisuallyHidden>
            </StickerButton>
          </div>
        </div>
      </Panel>
      </div>

      {/* SECONDARY */}
      <div className={cn('flex min-w-0 flex-col gap-6', aside && 'min-h-0 flex-1 overflow-y-auto pr-1 pb-8 [scrollbar-color:var(--color-rune)_transparent] [scrollbar-width:thin] [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]')}>
        <TemptationLedger preview={preview} onTry={tryLine} onBan={onBan} bannedWords={draft.bannedWords} compact={aside} />

        {subjects.length > 1 && (
          <div className="flex items-center gap-3">
            <span id="brand-preview-with" className="font-mono text-label uppercase tracking-label text-dust">
              Preview with
            </span>
            <Select value={subject?.creature.id} onValueChange={preview.setCreatureId}>
              <SelectTrigger aria-labelledby="brand-preview-with" className="max-w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((s) => (
                  <SelectItem key={s.creature.id} value={s.creature.id}>
                    {s.creature.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className={cn('grid gap-5', !sheet && 'grid-cols-[minmax(0,1fr)_auto]')}>
          <div className="flex min-w-0 flex-col gap-4">
            {!hideWritten && (
              <div className="flex flex-col gap-2">
                <h3 className="font-mono text-label uppercase tracking-label text-dust">Line as written</h3>
                <HighlightedLine segments={preview.segments} empty="Type a line to test it." />
                <p className="font-mono text-micro uppercase text-dust">{preview.usingSample ? `Sample line from ${subject?.creature.name ?? 'the creature'}` : `Your line, checked as ${preview.mode === 'marketing' ? 'marketing copy' : 'a live reply'}`}</p>
              </div>
            )}
            <VerdictList ok={preview.result?.ok ?? false} failed={preview.failed} hasLine={Boolean(preview.line)} findings={preview.findings} onAddFact={onAddFact} />
          </div>
          <div className={cn('pt-1', sheet ? 'flex flex-wrap items-start gap-5' : 'flex flex-col items-center gap-3')}>
            <EndCardPreview draft={draft} />
            <BrandPlate draft={draft} />
          </div>
        </div>

        {!subject && (
          <p className="text-small text-ash">
            Summon a creature to see it speak.{' '}
            <StickerLink to="/summon" variant="ghost" size="sm">
              Open Summon
            </StickerLink>
          </p>
        )}

        <p className="font-mono text-micro uppercase leading-snug text-dust">Layout preview. The exported reel draws this card on canvas.</p>

        <AskCreature preview={preview} />
      </div>
    </section>
  )
}
