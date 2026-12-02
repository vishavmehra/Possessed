/**
 * Left column: who stars (creature + optional rival), which format (radiogroup deck), and the brief (Ouija + fields).
 */
import { useId, useRef } from 'react'
import { Check } from 'lucide-react'
import { motion } from 'motion/react'
import { RadioGroup as RG } from 'radix-ui'
import { getPersonality } from '@shared/personalities'
import { LANGUAGES, type Creature, type Language, type Product, type ReelFormat } from '@shared/schemas'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { OuijaPrompt } from '@/components/interactions'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Chip, DemoTag, Field, Input, Panel, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Sigil, StickerLink, ToggleGroup, ToggleGroupItem } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useSfx } from '@/engine/audio'
import { ctaOptions } from '@/rituals/brand/brandStore'
import { useReducedMotion } from '@/state/session'
import { duration, ease, stagger } from '@/styles/motion'
import { cardFor, FORMAT_CARDS, isOpen } from '../formats'
import { BRIEF_MAX, LANGUAGE_LABEL } from '../reelOps'
import type { Unleash } from '../useUnleash'

type Pair = { creature: Creature; product: Product }

export function CreatureRow({ u, all, onChange }: { u: Unleash; all: Pair[]; onChange: (id: string) => void }) {
  const { creature, product } = u.main
  return (
    <div className="flex items-center gap-3">
      <div className="h-16 w-14 shrink-0">
        <CreatureThumb creature={creature} product={product} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-sans text-heading font-semibold leading-tight text-bone">{creature.name}</p>
        <p className="text-small leading-snug text-ash">{product.name}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Chip size="sm" tone="violet">
            {getPersonality(creature.personalityCardId).name}
          </Chip>
          {(creature.isDemo || product.isDemo) && <DemoTag />}
          <Select value={creature.id} onValueChange={onChange}>
            <SelectTrigger aria-label="Change creature" className="ml-auto w-auto shrink-0 gap-1.5 px-3 text-small" disabled={u.writing || u.exp.status === 'running'}>
              Change
            </SelectTrigger>
            <SelectContent>
              {all.map((p) => (
                <SelectItem key={p.creature.id} value={p.creature.id}>
                  {p.creature.name}
                  {p.creature.isDemo ? ' (demo)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  )
}

export function RivalPicker({ u, all, rivalId, onChange }: { u: Unleash; all: Pair[]; rivalId: string | null; onChange: (id: string | null) => void }) {
  const others = all.filter((p) => p.creature.id !== u.main.creature.id)
  return (
    <Field label="Opponent" hint="Optional. With no rival the creature roasts the whole shelf.">
      <Select value={rivalId ?? 'none'} onValueChange={(v) => onChange(v === 'none' ? null : v)}>
        <SelectTrigger disabled={u.writing}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No rival, roast the shelf</SelectItem>
          {others.map((p) => (
            <SelectItem key={p.creature.id} value={p.creature.id}>
              {p.creature.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** Fusion Birth is told with the two parents on the table: show who they are, or say honestly that the newborn tells it alone. */
export function FusionCast({ u }: { u: Unleash }) {
  const { parents, main } = u
  return (
    <div className="flex flex-col gap-2.5 rounded-panel border border-slab bg-crypt px-3.5 py-3">
      <p className="font-mono text-label uppercase tracking-label text-ash">On the table</p>
      {parents ? (
        <>
          <ul className="grid grid-cols-[1fr_auto_1fr] items-center gap-2" aria-label="The parents of this creature">
            {parents.flatMap((p, i) => [
              ...(i > 0 ? [<li key="plus" aria-hidden className="font-display text-title leading-none text-candy">+</li>] : []),
              <li key={p.creature.id} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                <span className="h-16 w-14">
                  <CreatureThumb creature={p.creature} product={p.product} />
                </span>
                <span className="line-clamp-2 min-w-0 text-small font-semibold leading-tight text-bone">{p.creature.name}</span>
              </li>,
            ])}
          </ul>
          <p className="text-small text-ash">
            They share the table, the lightning arrives, the seam closes, and {main.creature.name} speaks its first lines.
          </p>
        </>
      ) : (
        <p className="text-small text-ash">
          The parents of {main.creature.name} are no longer in the Crypt, so it tells the story alone, as the one who survived the table.
        </p>
      )}
      <p className="font-mono text-micro uppercase tracking-label text-dust">A fictional concept, labelled as one in the reel</p>
    </div>
  )
}

export function FormatDeck({ value, onChange, disabled, qa = false, fusion = false }: { value: ReelFormat; onChange: (f: ReelFormat) => void; disabled?: boolean; qa?: boolean; fusion?: boolean }) {
  const reduced = useReducedMotion()
  const play = useSfx()
  const id = useId()
  const arrow = useRef(false)
  // one pick per change even if both the arrow-focus path and radix's own value change fire for the same key press
  const picked = useRef<ReelFormat | null>(null)
  const pick = (f: ReelFormat) => {
    if (f === value || picked.current === f || !isOpen(f, { qa, fusion }) || disabled) return
    picked.current = f
    play('cardFlip')
    onChange(f)
  }
  return (
    <RG.Root
      value={value}
      onValueChange={(v) => pick(cardFor(v as ReelFormat).format)}
      // native radio pattern: an arrow key moves AND selects; unfinished formats stay focusable but never selected
      onKeyDownCapture={(e) => (arrow.current = e.key.startsWith('Arrow'))}
      onKeyUpCapture={() => (arrow.current = false)}
      aria-label="Reel format"
      orientation="vertical"
      className="flex flex-col gap-2.5"
    >
      {FORMAT_CARDS.map((c, i) => {
        const ready = isOpen(c.format, { qa, fusion })
        const needsFusion = !ready && c.needs === 'fusion'
        const checked = c.format === value
        const reasonId = `${id}-${c.format}-reason`
        return (
          <motion.div
            key={c.format}
            // fan-out: the deck deals itself from one stacked pile (batch reveal)
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -i * 64, rotate: (i - 2) * 2.5 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ duration: reduced ? duration.micro : duration.section, ease: ease.out, delay: reduced ? 0 : i * stagger.base }}
            style={{ zIndex: FORMAT_CARDS.length - i }}
            className="relative"
          >
            <RG.Item
              value={c.format}
              aria-disabled={!ready || undefined}
              aria-describedby={ready ? undefined : reasonId}
              onFocus={() => {
                if (arrow.current) pick(c.format)
              }}
              className={cn(
                'group flex w-full items-stretch overflow-hidden rounded-sticker border-2 bg-crypt text-left transition-[border-color,box-shadow,transform] duration-150',
                'focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus)',
                checked ? 'border-bone shadow-hard-violet' : 'border-slab',
                ready ? 'cursor-pointer hover:border-bone/60' : 'cursor-not-allowed',
              )}
            >
              <span aria-hidden className={cn('w-2.5 shrink-0', { blood: 'bg-blood', violet: 'bg-violet', ecto: 'bg-ecto', candy: 'bg-candy' }[c.tone], !ready && 'opacity-35')} />
              <span className="flex min-w-0 flex-1 flex-col gap-1 px-3.5 py-3">
                <span className="flex items-center gap-2">
                  <span className={cn('font-sans text-body font-semibold', ready ? 'text-bone' : 'text-ash')}>{c.label}</span>
                  {checked && <Check aria-hidden className="size-4 text-violet" strokeWidth={3} />}
                  {!ready && (
                    <Chip size="sm" variant="outline" className="ml-auto">
                      {needsFusion ? 'Needs a fusion' : 'Not finished'}
                    </Chip>
                  )}
                </span>
                <span className="text-small text-ash">{c.blurb}</span>
                {checked && <span className="text-small italic text-bone/85">&ldquo;{c.example}&rdquo;</span>}
                <span className="flex flex-wrap gap-x-2 font-mono text-micro uppercase tracking-label text-dust">
                  {[`~${Math.round(c.seconds)} S`, c.needs === 'fusion' ? 'A fused creature' : c.creatures.max > 1 ? '1 or 2 creatures' : '1 creature', '9:16'].map((m, i) => (
                    <span key={m} className="whitespace-nowrap">
                      {i > 0 ? '· ' : ''}
                      {m}
                    </span>
                  ))}
                </span>
                {!ready && (
                  <span id={reasonId} className="text-small text-ash">
                    {c.disabledReason}
                  </span>
                )}
              </span>
            </RG.Item>
            {needsFusion && (
              <StickerLink to="/stitch" variant="secondary" size="sm" icon={<Sigil name="stitch" size={16} />} className="mt-2 coarse:min-h-11">
                Open the operating table
              </StickerLink>
            )}
          </motion.div>
        )
      })}
    </RG.Root>
  )
}

const BEAT_LABEL = { hook: 'Opens with', answer: 'Answers', cta: 'Signs off' } as const

/** The brief handed over from Whispers: a paper slip pinned above the Ouija board. */
function HandedBrief({ u, onDrop, busy }: { u: Unleash; onDrop?: () => void; busy: boolean }) {
  const b = u.incoming!
  const lines = b.lines
  const beats: [keyof typeof BEAT_LABEL, string][] = lines
    ? [['hook', lines.hook], ['answer', lines.answer], ...(lines.cta ? ([['cta', lines.cta]] as [keyof typeof BEAT_LABEL, string][]) : [])]
    : []
  return (
    <Panel variant="specimen" padding="sm" tape="tl" className="relative rotate-[0.6deg] text-void">
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip size="sm" tone="violet" variant="solid">
          From Whispers
        </Chip>
        {b.isDemo && <DemoTag />}
      </div>
      {lines ? (
        <>
          <p className="mt-2 font-sans text-small font-bold leading-snug">A shopper question, answered without guessing</p>
          <blockquote className="mt-1.5 border-l-2 border-void/40 pl-2.5 text-small italic leading-snug">{b.question ?? lines.hook}</blockquote>
          <dl className="mt-3 flex flex-col gap-1.5">
            {beats.map(([beat, text]) => (
              <div key={beat} className="grid grid-cols-[5.5rem_1fr] gap-2">
                <dt className="pt-0.5 font-mono text-micro font-bold uppercase tracking-label text-void/60">{BEAT_LABEL[beat]}</dt>
                <dd className="text-small leading-snug">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-small leading-snug text-void/80">
            {u.fixLocked
              ? 'The creature says only these vetted lines. The label does not answer this yet, so the reel never states the missing fact.'
              : 'Pick Customer Q&A to make the reel from these lines.'}
          </p>
        </>
      ) : (
        <>
          <p className="mt-2 font-sans text-small font-bold leading-snug">A brief from shopper questions</p>
          <p className="mt-1 line-clamp-4 text-small leading-snug">{b.text}</p>
          <p className="mt-2 text-small leading-snug text-void/80">Sent to the spirit after your own words.</p>
        </>
      )}
      {b.requiresApproval && <p className="mt-2 text-small leading-snug text-void/80">Brand rules hold this reel until a person approves it. Only then can it be downloaded or shared.</p>}
      {onDrop && (
        <button
          type="button"
          onClick={onDrop}
          disabled={busy}
          className="mt-3 min-h-11 font-mono text-label uppercase tracking-label text-void underline decoration-void/40 underline-offset-4 hover:decoration-void disabled:opacity-50"
        >
          Set this brief aside
        </button>
      )}
    </Panel>
  )
}

export function BriefPanel({ u, onDropIncoming }: { u: Unleash; onDropIncoming?: () => void }) {
  const set = (k: keyof Unleash['brief']) => (e: React.ChangeEvent<HTMLInputElement>) => u.setBrief({ ...u.brief, [k]: e.target.value })
  const busy = u.writing || u.exp.status === 'running'
  const filled = [u.brief.audience, u.brief.tone, u.brief.cta].filter((x) => x.trim()).length
  const ctas = ctaOptions(u.kit)
  return (
    <div className="flex flex-col gap-5">
      {u.incoming && <HandedBrief u={u} onDrop={onDropIncoming} busy={busy} />}
      <OuijaPrompt
        value={u.brief.message}
        onChange={(message) => u.setBrief({ ...u.brief, message })}
        onSubmit={() => void u.write()}
        maxLength={BRIEF_MAX}
        submitLabel="Send it across"
        hint="Optional. The planchette follows what you type. Ctrl+Enter writes the reel."
        disabled={busy}
      />
      {u.briefError && (
        <p role="alert" className="text-small text-candy">
          {u.briefError}
        </p>
      )}
      {u.briefFlags.length > 0 && <p className="text-small text-candy">Some words were neutralised before they reached the spirit.</p>}
      <div className="grid gap-4">
        <Accordion type="single" collapsible defaultValue={filled > 0 ? 'more' : undefined}>
          <AccordionItem value="more" className="border-b-0">
            <AccordionTrigger className="text-body font-medium">
              <span className="flex flex-col gap-0.5">
                More direction
                <span className="font-mono text-micro uppercase tracking-label text-dust">
                  {filled > 0 ? `${filled} of 3 set` : 'Audience, tone, call to action'}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid gap-4 pt-1 pb-2">
                <Field label="Audience">
                  <Input value={u.brief.audience} onChange={set('audience')} maxLength={120} placeholder={u.main.product.identity.targetBuyer || 'Anyone with a shelf'} disabled={busy} />
                </Field>
                <Field label="Tone">
                  <Input value={u.brief.tone} onChange={set('tone')} maxLength={120} placeholder={u.brand?.tone || 'Follows the personality'} disabled={busy} />
                </Field>
                <Field label="Call to action" hint={ctas.length > 1 ? 'Tap one of the brand calls to action below or type your own.' : undefined}>
                  <Input value={u.brief.cta} onChange={set('cta')} maxLength={80} placeholder={u.kit?.cta || 'Scan the pack'} disabled={busy} />
                </Field>
                {ctas.length > 1 && (
                  <ul aria-label="Brand calls to action" className="-mt-2 flex list-none flex-wrap gap-1.5">
                    {ctas.map((c) => (
                      <li key={c}>
                        <Chip size="md" pressed={u.brief.cta.trim().toLowerCase() === c.toLowerCase()} onClick={() => u.setBrief({ ...u.brief, cta: c })} disabled={busy} className="coarse:min-h-11">
                          {c}
                        </Chip>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <div className="flex flex-col gap-2">
          <span id="unleash-lang" className="font-sans text-small font-medium text-bone">
            Language
          </span>
          <ToggleGroup
            type="single"
            value={u.language}
            onValueChange={(v) => v && u.setLanguage(v as Language)}
            aria-labelledby="unleash-lang"
            disabled={busy}
          >
            {LANGUAGES.map((l) => (
              <ToggleGroupItem key={l} value={l} className="h-11 min-w-11">
                {LANGUAGE_LABEL[l]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <p className="font-mono text-label uppercase tracking-label text-dust">Length is set by the format: about {Math.round(cardFor(u.format).seconds)} s.</p>
      </div>
    </div>
  )
}
