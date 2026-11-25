import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Wrench } from 'lucide-react'
import { motion } from 'motion/react'
import type { Creature, Product } from '@shared/schemas'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { DemoTag, GlitchText, Panel, Sigil, StickerButton } from '@/components/ui'
import { useImageUrl } from '@/services/images'
import { useReducedMotion } from '@/state/session'
import { duration, ease } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { C } from './copy'
import { langOfText, type Dataset, type Focal } from './view'

/** How long the two example quotes take to type onto the specimen label (tuned, not measured). */
const TYPE_MS = 1100
/** Zero-width space: makes the h1 text differ while the label types, so GlitchText plays when it resolves. Invisible and not read aloud. */
const HOLD = '\u200B'

const asQuote = (q: string) => `“${q}”`
const glyphCount = (s: string) => Array.from(s).length

/**
 * Types `total` characters over TYPE_MS with requestAnimationFrame. Restarts only when `key` (the quote text) changes,
 * never on a plain re-render. `resolved` turns true once the first run has finished and stays true, so the h1 is held
 * back only on first mount. Reduced motion, or nothing to type: the end state at once.
 */
function useTypedChars(key: string, total: number, reduced: boolean): { chars: number; resolved: boolean } {
  const [s, setS] = useState({ key: '', n: 0, resolved: false })
  useEffect(() => {
    if (reduced || total === 0) return
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      const f = Math.min(1, Math.max(0, (now - t0) / TYPE_MS))
      const n = Math.round(f * total)
      setS((p) => (p.key === key && p.n === n && (f < 1 || p.resolved) ? p : { key, n, resolved: p.resolved || f >= 1 }))
      if (f < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [key, total, reduced])
  if (reduced || total === 0) return { chars: total, resolved: true }
  return { chars: s.key === key ? s.n : 0, resolved: s.resolved }
}

/**
 * The focal point: ONE insight sentence (h1, Unbounded) and, taped beside it, the specimen label of the product it
 * is about. The sentence says "this product", so the label and the sentence are never separated (never a string replace).
 * DOM order is reading order: sentence, support, notes, actions, then the label. On desktop the label sits in the right column.
 */
export function FocalBand({
  focal,
  dataset,
  scopeTotal,
  datasetTotal,
  product,
  productTotal,
  actions,
  onSeeQuestions,
  onDraftFix = null,
  fallbackHaunt,
  compact,
  creature,
}: {
  focal: Focal
  dataset: Dataset
  /** questions in the current scope (dataset + product filter) */
  scopeTotal: number
  /** questions in the whole dataset */
  datasetTotal: number
  product: Product | undefined
  /** this product's questions inside the current scope */
  productTotal: number
  actions: ReactNode
  onSeeQuestions: (() => void) | null
  /** Whisper-to-Fix for the focal gap (null when the sentence is not a gap) */
  onDraftFix?: (() => void) | null
  /** set when the screen fell back to the demo sample: where Haunt lives, for the note */
  fallbackHaunt: string | null
  compact: boolean
  /** the creature that lives in this product (from the Crypt): it sleeps while the label is typed, then wakes */
  creature?: Creature
}) {
  const demo = dataset === 'demo'
  const reduced = useReducedMotion()
  const quotes = focal.examples.slice(0, 2).map(asQuote)
  const total = quotes.reduce((n, q) => n + glyphCount(q), 0)
  const { chars, resolved } = useTypedChars(quotes.join('\u0001'), total, reduced)
  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(250px,310px)] lg:grid-rows-[auto_1fr]">
      <div className="relative min-w-0 pt-7 lg:col-start-1 lg:row-start-1">
        {demo && <DemoTag label={C.demo.tag} className="absolute top-0 left-0" />}
        <h1
          className={cn(
            'font-display text-bone text-balance [overflow-wrap:anywhere]',
            !compact && focal.sentence.length <= 70 ? 'text-title lg:text-display' : 'text-title',
          )}
        >
          <GlitchText as="span" text={resolved ? focal.sentence : focal.sentence + HOLD} className="block" />
          {demo && <span className="sr-only"> {C.demo.sr}</span>}
        </h1>
      </div>
      <div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-2">
        {focal.support && <p className="max-w-[62ch] text-body text-ash">{focal.support}</p>}
        {demo && (
          <p role="note" className="max-w-[62ch] border-l-2 border-candy pl-3 text-small text-bone">
            {C.demo.banner(datasetTotal)}
          </p>
        )}
        {fallbackHaunt && (
          <p className="max-w-[62ch] text-small text-ash">
            No live whispers yet.{' '}
            <Link to={fallbackHaunt} className="relative text-bone underline decoration-rune underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3.5 after:content-[''] hover:decoration-bone">
              Open Haunt
            </Link>{' '}
            to collect your first.
          </p>
        )}
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
      <SpecimenLabel
        focal={focal}
        dataset={dataset}
        product={product}
        scopeTotal={scopeTotal}
        productTotal={productTotal}
        onSeeQuestions={onSeeQuestions}
        onDraftFix={onDraftFix}
        quotes={quotes}
        typedChars={chars}
        awake={resolved}
        creature={creature}
        className="lg:col-start-2 lg:row-span-2 lg:row-start-1"
      />
    </div>
  )
}

/** One quote in mono. Screen readers get the whole quote; sighted users see it typed, the untyped tail kept invisible so nothing reflows. */
function TypedQuote({ text, typed, active }: { text: string; typed: number; active: boolean }) {
  const glyphs = Array.from(text)
  return (
    <li lang={langOfText(text)} className="font-mono text-small leading-snug text-void [overflow-wrap:anywhere]">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {glyphs.slice(0, typed).join('')}
        {active && (
          <span className="relative inline-block h-[1em] w-0 align-text-bottom">
            <span className="absolute inset-y-0 left-0 w-0.5 animate-pulse bg-void" />
          </span>
        )}
        <span className="invisible">{glyphs.slice(typed).join('')}</span>
      </span>
    </li>
  )
}

function SpecimenLabel({
  focal,
  dataset,
  product,
  scopeTotal,
  productTotal,
  onSeeQuestions,
  onDraftFix,
  quotes,
  typedChars,
  awake,
  creature,
  className,
}: {
  focal: Focal
  dataset: Dataset
  product: Product | undefined
  scopeTotal: number
  productTotal: number
  onSeeQuestions: (() => void) | null
  onDraftFix: (() => void) | null
  /** the example quotes, already wrapped in curly quotes */
  quotes: string[]
  /** how many characters (across all quotes, in order) are on the label so far */
  typedChars: number
  /** the typing has finished: the creature wakes */
  awake: boolean
  creature?: Creature
  className?: string
}) {
  const reduced = useReducedMotion()
  const src = useImageUrl(product?.cutout)
  let before = 0
  const rows = quotes.map((text) => {
    const len = glyphCount(text)
    const typed = Math.min(len, Math.max(0, typedChars - before))
    const row = { text, typed }
    before += len
    return row
  })
  const firstOpen = rows.findIndex((r) => r.typed < glyphCount(r.text))
  return (
    <motion.div
      className={cn('w-full max-w-[340px] justify-self-start lg:mt-6 lg:justify-self-end', className)}
      initial={reduced ? false : { opacity: 0, y: -16, rotate: 2.5 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ duration: duration.section, ease: ease.out }}
    >
    <Panel
      as="aside"
      variant="specimen"
      tape="top"
      padding="md"
      aria-label={product ? C.specimen.about(product.name) : C.specimen.aboutAll}
      className="h-fit w-full rotate-[0.8deg]"
    >
      <div className="flex items-center gap-4">
        <span className="grid size-[72px] shrink-0 sm:size-24 place-items-center overflow-hidden rounded-stamp bg-tomb">
          {creature && product ? (
            <CreatureThumb creature={creature} product={product} sleeping={!awake} className="size-full" />
          ) : src && product ? <img src={src} alt={product.name} className="size-full object-contain p-1.5" decoding="async" /> : <Sigil name="whispers" size={40} strokeWidth={1.5} className="text-dust" />}
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="font-sans text-heading leading-tight font-semibold text-void [overflow-wrap:anywhere]">{product?.name ?? C.specimen.all}</p>
          <p className="font-mono text-label uppercase text-void/75">{product ? C.specimen.countProduct(productTotal, scopeTotal) : C.specimen.countAll(scopeTotal)}</p>
          {product?.isDemo && dataset !== 'demo' && <DemoTag label={C.demo.product} title="A fictional product from the Demo Crypt" className="self-start" />}
        </div>
      </div>
      {rows.length > 0 && (
        <ul className="mt-4 flex list-none flex-col gap-2 border-t-2 border-dashed border-void/30 pt-3">
          {rows.map((r, i) => (
            <TypedQuote key={`${i}:${r.text}`} text={r.text} typed={r.typed} active={i === firstOpen} />
          ))}
        </ul>
      )}
      {onSeeQuestions && (
        <StickerButton variant="ghost" size="sm" block onClick={onSeeQuestions} className="mt-4 [--sb-edge:var(--color-void)] [--sb-text:var(--color-void)]" icon={<Sigil name="whispers" size={16} strokeWidth={1.75} />}>
          {C.gaps.seeAll(focal.count)}
        </StickerButton>
      )}
      {onDraftFix && (
        <StickerButton variant="special" size="sm" block onClick={onDraftFix} className="mt-2.5" icon={<Wrench strokeWidth={1.75} />}>
          {C.fix.draft}
        </StickerButton>
      )}
    </Panel>
    </motion.div>
  )
}
