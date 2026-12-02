import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Product } from '@shared/schemas'
import { Chip } from '@/components/ui/Chip'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/input'
import { Panel } from '@/components/ui/Panel'
import { Sigil, type SigilName } from '@/components/ui/Sigil'
import { Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { useSfx } from '@/engine/audio'
import { COPY } from '../copy'
import { HERO } from '../heroSpecimen'
import { noDash } from '../noDash'
import type { DemoCrypt } from '../useDemoCrypt'

const P = COPY.business.proof
const R = P.rules
const MAX_LINE = 140

type Guard = typeof import('@shared/guardrails')

/**
 * The brand half of the business band. Four proofs, none of them a promise: the rules check runs the real deterministic
 * guardrail on whatever is typed, the approval path is the real review state machine's vocabulary, the label is a real
 * file the Label Kit baked, and the Pitch Pack is the real one-pager the Codex presses.
 */
export function BrandProof({ crypt, near }: { crypt: DemoCrypt; near: boolean }) {
  const product = crypt.pair('sauce-boss')?.product ?? null
  return (
    <div className="mt-16 lg:mt-24">
      <h3 id="entrance-proof-title" data-silk-anchor className="font-display text-heading leading-tight font-[650] text-bone">
        {P.title}
      </h3>
      <p data-silk-avoid className="mt-3 max-w-[48ch] text-body text-ash">
        {P.lead}
      </p>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-12 lg:gap-x-10 lg:gap-y-14">
        <RulesCheck product={product} active={near} className="lg:col-span-7" />
        <Approval className="lg:col-span-5 lg:mt-12 lg:self-start" />
        <Printable
          id="label"
          sigil="haunt"
          title={P.label.title}
          lead={P.label.lead}
          image={{ src: '/assets/demo/proof/label-kit-sauce-boss.jpg', alt: P.label.alt, w: 480, h: 676 }}
          to={`/haunt/${HERO.creatureId}`}
          link={P.label.link}
          className="lg:col-span-6"
        />
        <Printable
          id="pitch"
          sigil="codex"
          title={P.pitch.title}
          lead={P.pitch.lead}
          image={{ src: '/assets/demo/proof/pitch-pack-sauce-boss.jpg', alt: P.pitch.alt, w: 480, h: 678 }}
          to={`/codex?c=${HERO.creatureId}`}
          link={P.pitch.link}
          className="lg:col-span-6 lg:mt-14"
        />
      </div>
    </div>
  )
}

/** Type a claim; the real guardrail (shared with the Spirit Router) says what the bottle would say instead. */
function RulesCheck({ product, active, className }: { product: Product | null; active: boolean; className?: string }) {
  const play = useSfx()
  const fieldId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [guard, setGuard] = useState<Guard | null>(null)
  const [failed, setFailed] = useState(false)
  const [draft, setDraft] = useState<string>(R.samples[0])
  const [checked, setChecked] = useState<string>(R.samples[0])
  const [fieldError, setFieldError] = useState<string | null>(null)

  useEffect(() => {
    if (!active || guard) return
    let alive = true
    import('@shared/guardrails').then(
      (m) => alive && setGuard(m),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [active, guard])

  const verdict = useMemo(
    () => (guard && product && checked.trim() ? guard.checkText(checked, { facts: product.facts, language: 'en', mode: 'marketing' }) : null),
    [guard, product, checked],
  )
  const verified = product?.facts.filter((f) => f.verified).length ?? 0

  const run = (text: string) => {
    const t = text.trim()
    if (!t) {
      setFieldError(R.empty)
      play('uiError')
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    setChecked(t)
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    play('uiPress')
    run(draft)
  }

  return (
    <Panel variant="inset" padding="md" className={className} aria-labelledby={`${fieldId}-title`} as="section">
      <div className="flex items-center gap-3">
        <Sigil name="brand" size={28} strokeWidth={1.5} className="text-violet" />
        <h4 id={`${fieldId}-title`} data-silk-anchor className="font-sans text-heading font-semibold text-bone">
          {R.title}
        </h4>
      </div>
      <p data-silk-avoid className="mt-2 max-w-[56ch] text-small text-ash">
        {R.lead}
      </p>

      <div role="group" aria-label={R.samplesLabel} className="mt-5 flex flex-wrap gap-2">
        {R.samples.map((s) => (
          <Chip
            key={s}
            pressed={checked === s}
            onClick={() => {
              play('uiPress')
              setDraft(s)
              run(s)
            }}
            className="min-h-11 whitespace-normal text-left"
          >
            {s}
          </Chip>
        ))}
      </div>

      <form onSubmit={onSubmit} className="mt-4 flex items-end gap-2" noValidate>
        <Field label={R.tryLabel} error={fieldError} className="min-w-0 flex-1" aside={`${draft.length}/${MAX_LINE}`}>
          <Input
            ref={inputRef}
            value={draft}
            maxLength={MAX_LINE}
            placeholder={R.placeholder}
            onChange={(e) => {
              setDraft(e.target.value)
              if (fieldError) setFieldError(null)
            }}
          />
        </Field>
        <StickerButton type="submit" variant="secondary" size="md" sound={false}>
          {R.check}
        </StickerButton>
      </form>

      <div aria-live="polite" className="mt-5 min-h-[9.5rem]">
        {failed && <p className="text-small text-candy">{COPY.business.error}</p>}
        {verdict && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Stamp tone={verdict.ok ? 'ecto' : 'blood'} size="md" rotate={verdict.ok ? 2 : -3}>
                {verdict.ok ? R.passed : R.caught}
              </Stamp>
              {verdict.reasons.map((r) => (
                <Chip key={r} tone="blood" variant="outline" size="sm">
                  {R.reasons[r] ?? r}
                </Chip>
              ))}
            </div>
            {verdict.ok ? (
              <p className="max-w-[52ch] text-small text-ash">{R.passedNote}</p>
            ) : (
              <div className="paper w-fit max-w-full rotate-[-0.5deg] rounded-sticker border-2 border-ink px-4 py-3 text-void shadow-hard-sm">
                <p className="font-mono text-micro font-bold text-void/60 uppercase tracking-label">{R.saysInstead}</p>
                <p className="mt-1 text-body leading-snug font-medium">{noDash(verdict.safeText)}</p>
              </div>
            )}
          </div>
        )}
      </div>
      {product && (
        <div className="mt-2 flex flex-col gap-1">
          <p className="font-mono text-micro text-dust uppercase tracking-label">{R.against(verified, product.name)}</p>
          <p className="max-w-[60ch] text-small text-dust">{R.disclaimer}</p>
        </div>
      )}
      <StickerLink to="/brand" data-silk-anchor variant="ghost" size="sm" className="mt-5 coarse:min-h-11" trailingIcon={<ArrowRight aria-hidden className="size-4" strokeWidth={1.75} />}>
        {R.link}
      </StickerLink>
    </Panel>
  )
}

/** The review path as stamps: draft, in review, approved, with the two ways out. Vocabulary is the real state machine's. */
function Approval({ className }: { className?: string }) {
  const A = P.approval
  const tones = ['bone', 'candy', 'ecto'] as const
  const tilt = [-3, 2, -2] as const
  return (
    <Panel variant="plain" padding="md" as="section" aria-labelledby="entrance-approval-title" className={className}>
      <div className="flex items-center gap-3">
        <Sigil name="exorcise" size={28} strokeWidth={1.5} className="text-violet" />
        <h4 id="entrance-approval-title" data-silk-anchor className="font-sans text-heading font-semibold text-bone">
          {A.title}
        </h4>
      </div>
      <p data-silk-avoid className="mt-2 max-w-[48ch] text-small text-ash">
        {A.lead}
      </p>
      <ol aria-label={A.title} className="mt-6 flex list-none flex-wrap items-center gap-x-2 gap-y-4">
        {A.steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <Stamp tone={tones[i] ?? 'bone'} size="md" rotate={tilt[i] ?? 0}>
              {s}
            </Stamp>
            {i < A.steps.length - 1 && <ArrowRight aria-hidden className="size-4 text-dust" strokeWidth={1.75} />}
          </li>
        ))}
      </ol>
      <ul aria-label={A.branchNote} className="mt-5 flex list-none flex-wrap items-center gap-3 border-t border-slab pt-4">
        <li>
          <Stamp tone="blood" size="sm" rotate={-2}>
            {A.branches[0]}
          </Stamp>
        </li>
        <li>
          <Stamp tone="violet" size="sm" rotate={2}>
            {A.branches[1]}
          </Stamp>
        </li>
      </ul>
      <p data-silk-avoid className="mt-3 max-w-[44ch] text-small text-dust">
        {A.branchNote}
      </p>
      <StickerLink to="/brand" data-silk-anchor variant="ghost" size="sm" className="mt-5 coarse:min-h-11" trailingIcon={<ArrowRight aria-hidden className="size-4" strokeWidth={1.75} />}>
        {A.link}
      </StickerLink>
    </Panel>
  )
}

/** A printable artefact: the real file, taped on at a tilt, with what it is and where to make one. */
function Printable({
  id,
  sigil,
  title,
  lead,
  image,
  to,
  link,
  className,
}: {
  id: string
  sigil: SigilName
  title: string
  lead: string
  image: { src: string; alt: string; w: number; h: number }
  to: string
  link: string
  className?: string
}) {
  const [missing, setMissing] = useState(false)
  return (
    <section aria-labelledby={`entrance-print-${id}`} className={`flex flex-col gap-5 sm:flex-row sm:items-start ${className ?? ''}`}>
      {!missing && (
        <Panel variant="specimen" padding="none" tape="top" data-silk-avoid className="w-[11.5rem] shrink-0 -rotate-2 p-1.5 sm:w-[12.5rem]">
          <img
            src={image.src}
            alt={image.alt}
            width={image.w}
            height={image.h}
            loading="lazy"
            decoding="async"
            onError={() => setMissing(true)}
            className="block h-auto w-full"
          />
        </Panel>
      )}
      <div className="min-w-0">
        <div className="flex items-center gap-3">
          <Sigil name={sigil} size={28} strokeWidth={1.5} className="text-violet" />
          <h4 id={`entrance-print-${id}`} data-silk-anchor className="font-sans text-heading font-semibold text-bone">
            {title}
          </h4>
        </div>
        <p data-silk-avoid className="mt-2 max-w-[44ch] text-small text-ash">
          {lead}
        </p>
        <StickerLink to={to} data-silk-anchor variant="ghost" size="sm" className="mt-4 coarse:min-h-11" trailingIcon={<ArrowRight aria-hidden className="size-4" strokeWidth={1.75} />}>
          {link}
        </StickerLink>
      </div>
    </section>
  )
}
