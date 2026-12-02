import type { ReactNode } from 'react'
import { AccordionContent, AccordionItem, AccordionTrigger, Chip, Field, Input, Panel, Sigil, Switch, Textarea, ToggleGroup, ToggleGroupItem } from '@/components/ui'
import { LANGUAGES, type Language } from '@shared/schemas'
import { ALWAYS_ON, REACH_CAPTION, SECTION_TITLES } from '../copy'
import { LIMITS, approvedPhraseProblem, userRuleCap, type BrandDraft, type SectionId } from '../brandDraft'
import { ChipListInput } from '../fields/ChipListInput'
import { ColorField } from '../fields/ColorField'
import { FactRows } from '../fields/FactRows'
import { LogoField } from '../fields/LogoField'
import { RuleListInput } from '../fields/RuleListInput'

export interface SectionProps {
  draft: BrandDraft
  update: (patch: Partial<BrandDraft>) => void
  /** error message per field id (from validateDraft) */
  errors: Record<string, string>
}

const LANGUAGE_LABEL: Record<Language, string> = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' }

/** One accordion row: title, a mono summary that stays readable when collapsed, and a count of unresolved problems. */
export function Section({ id, summary, problems, children }: { id: SectionId; summary: ReactNode; problems: number; children: ReactNode }) {
  return (
    <AccordionItem value={id} data-section={id}>
      <AccordionTrigger>
        <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <span>{SECTION_TITLES[id]}</span>
          <span className="font-mono text-label uppercase text-dust">{summary}</span>
          {problems > 0 && (
            <Chip size="sm" tone="candy">
              {problems} to fix
            </Chip>
          )}
        </span>
      </AccordionTrigger>
      <AccordionContent className="flex max-w-[62ch] flex-col gap-7 pt-3">{children}</AccordionContent>
    </AccordionItem>
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function IdentitySection({ draft, update, errors }: SectionProps) {
  return (
    <>
      <Field label="Brand name" required error={errors['brand-name']} aside={`${draft.name.length}/${LIMITS.name}`}>
        <Input id="brand-name" value={draft.name} maxLength={LIMITS.name} placeholder="e.g. Sauce Boss" autoComplete="off" className="placeholder:text-dust" onChange={(e) => update({ name: e.target.value })} />
      </Field>
      <LogoField brandName={draft.name} logo={draft.logo} onChange={(logo) => update({ logo })} />
      <div className="grid gap-6 sm:grid-cols-2">
        <ColorField idBase="brand-primary" label="Primary colour" value={draft.primary} onChange={(primary) => update({ primary })} error={errors['brand-primary-hex']} warnLowContrast />
        <ColorField idBase="brand-secondary" label="Secondary colour" value={draft.secondary} onChange={(secondary) => update({ secondary })} error={errors['brand-secondary-hex']} />
      </div>
      <p className="-mt-3 text-small text-dust">Primary tints the reel end card and fills its button. Secondary is the button's hard shadow, the gaps in the sunburst and half of the rule under it. Colours too dark to read on the end card are lightened.</p>
      <div className="flex flex-col gap-2">
        <span id="brand-language-label" className="font-sans text-small font-semibold text-bone">
          Preferred language
        </span>
        <ToggleGroup type="single" value={draft.language} aria-labelledby="brand-language-label" onValueChange={(v) => v && update({ language: v as Language })}>
          {LANGUAGES.map((l) => (
            <ToggleGroupItem key={l} value={l} aria-label={LANGUAGE_LABEL[l]} className="coarse:min-h-11">
              {LANGUAGE_LABEL[l]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-small text-dust">Sets the language of the preview. Other screens can read it from the brand kit.</p>
      </div>
    </>
  )
}

export function VoiceSection({ draft, update, errors }: SectionProps) {
  const cap = userRuleCap(draft.approvedPhrases.length)
  return (
    <>
      <Field label="Tone" hint="How the brand sounds. Creatures keep their own personality and bend it toward this." error={errors['brand-tone']} aside={`${draft.tone.length}/${LIMITS.tone}`}>
        <Textarea id="brand-tone" value={draft.tone} maxLength={LIMITS.tone} rows={2} placeholder="Theatrical, warm, a little dramatic. Playful, never mean." onChange={(e) => update({ tone: e.target.value })} />
      </Field>
      <Field
        label="Approved phrases"
        hint="Lines the creature should lean on. They travel as one rule at the top of the list."
        error={errors['brand-phrase-input']}
        aside={`${draft.approvedPhrases.length}/${LIMITS.phrases}`}
      >
        <ChipListInput
          id="brand-phrase-input"
          values={draft.approvedPhrases}
          onChange={(approvedPhrases) => update({ approvedPhrases })}
          max={LIMITS.phrases}
          maxLen={LIMITS.phrase}
          noun="approved phrase"
          refuse={(v, existing) => approvedPhraseProblem(v, existing)}
          placeholder="Fresh from the vat, then Enter"
          chipTone="violet"
        />
      </Field>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="font-sans text-small font-semibold text-bone">Voice rules</h3>
          <p className="mt-1 text-small text-ash">Short instructions in your own words. {REACH_CAPTION}</p>
        </div>
        <RuleListInput
          idBase="brand-rule"
          addId="brand-rule-add"
          kind="rules"
          values={draft.rules}
          onChange={(rules) => update({ rules })}
          max={cap}
          maxLen={LIMITS.rule}
          noun="rule"
          offset={draft.approvedPhrases.length ? 1 : 0}
          placeholder="Keep replies to two short sentences."
          describedBy={errors['brand-rule-add'] ? 'brand-rule-add-error' : undefined}
        />
        {errors['brand-rule-add'] && <p id="brand-rule-add-error" className="text-small text-candy">{errors['brand-rule-add']}</p>}
      </div>
    </>
  )
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V']

/** The contract in plain sentences, written from the draft as it stands (nothing here is decorative). */
export function contractTerms(d: BrandDraft): string[] {
  const words = d.bannedWords
  const restrictions = d.restrictions.map((r) => r.trim()).filter(Boolean)
  const verified = d.facts.filter((f) => f.verified && f.key.trim() && f.value.trim()).length
  return [
    words.length ? `Never says ${words.slice(0, 4).map((w) => `"${w}"`).join(', ')}${words.length > 4 ? ` and ${words.length - 4} more` : ''}.` : 'No banned words yet.',
    restrictions.length ? `Keeps to ${plural(restrictions.length, 'restriction')}, starting with: ${restrictions[0]}` : 'No restrictions yet.',
    'Holds back the medical, health, nutrition, safety, price and competitor claims the checker recognises.',
    verified ? `May state ${plural(verified, 'verified fact')}, and nothing it cannot back.` : 'Has no verified facts, so it states none.',
  ]
}

export function GuardrailsSection({ draft, update }: SectionProps) {
  return (
    <>
      <Panel variant="specimen" tape="tl" annotation="Binding contract" padding="md" className="-rotate-1">
        <p className="text-body text-void">Whatever this brand's creatures say, they say under these terms. A line that breaks one is rewritten before anyone reads it.</p>
        <ol aria-label="Terms as they stand" className="mt-4 flex list-none flex-col gap-1.5 border-t-2 border-dashed border-void/30 pt-3">
          {contractTerms(draft).map((t, i) => (
            <li key={i} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-baseline gap-2 text-small text-void">
              <span aria-hidden className="font-mono text-micro font-bold uppercase tracking-label text-void/70">
                {ROMAN[i]}.
              </span>
              <span className="min-w-0 break-words">{t}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 flex min-w-0 items-end gap-3 border-b-2 border-dashed border-void/40 pb-1">
          <span className="shrink-0 font-mono text-micro font-bold uppercase tracking-label text-void/70">Bound for</span>
          <span className="min-w-0 flex-1 truncate font-sans text-heading font-semibold text-void">{draft.name.trim() || 'An unnamed brand'}</span>
          <Sigil name="brand" size={20} aria-hidden className="mb-0.5 shrink-0 text-void/70" />
        </p>
      </Panel>
      <Field label="Banned words" hint="Never said, even inside a longer word or spelled with dots, spaces or lookalike letters." aside={`${draft.bannedWords.length}/${LIMITS.bannedWords}`}>
        <ChipListInput
          id="brand-banned-input"
          values={draft.bannedWords}
          onChange={(bannedWords) => update({ bannedWords })}
          max={LIMITS.bannedWords}
          maxLen={LIMITS.bannedWord}
          noun="banned word"
          placeholder="cheap, then Enter"
          chipTone="candy"
          emptyNote="No banned words yet."
        />
      </Field>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="font-sans text-small font-semibold text-bone">Claims and topics to avoid</h3>
          <p className="mt-1 text-small text-ash">For example "Never mention competitors" or "Do not make health claims". Quoted phrases and topic words are enforced; anything else is a polite request.</p>
        </div>
        <RuleListInput idBase="brand-restriction" kind="restrictions" values={draft.restrictions} onChange={(restrictions) => update({ restrictions })} max={LIMITS.restrictions} maxLen={LIMITS.restriction} noun="restriction" placeholder='Never say "guaranteed".' />
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="font-sans text-small font-semibold text-bone">Always on</h3>
        <ul className="flex list-none flex-wrap gap-2">
          {ALWAYS_ON.map((t) => (
            <li key={t}>
              <Chip tone="neutral" variant="outline">
                {t}
              </Chip>
            </li>
          ))}
        </ul>
        <p className="text-small text-dust">These are held back unless a verified fact below backs them. You cannot switch them off.</p>
      </div>
    </>
  )
}

export function FactsSection({ draft, update, errors }: SectionProps) {
  return (
    <>
      <p className="text-small text-ash">What the brand will stand behind. A verified fact is the only thing that lets a creature state a claim such as "It is vegan." Reel scripts read the first 10 facts; the checker reads all of them.</p>
      <FactRows facts={draft.facts} onChange={(facts) => update({ facts })} errors={errors} />
    </>
  )
}

export function EndCardSection({ draft, update, errors }: SectionProps) {
  return (
    <>
      <Field label="Tagline" hint="One line under the brand name on the reel end card." error={errors['brand-tagline']} aside={`${draft.tagline.length}/${LIMITS.tagline}`}>
        <Input id="brand-tagline" value={draft.tagline} maxLength={LIMITS.tagline} placeholder="Every plate deserves a scene." onChange={(e) => update({ tagline: e.target.value })} />
      </Field>
      <Field label="Button text" hint="The default call to action on the end card." error={errors['brand-cta']} aside={`${draft.cta.length}/${LIMITS.cta}`}>
        <Input id="brand-cta" value={draft.cta} maxLength={LIMITS.cta} placeholder="Meet the sauce" onChange={(e) => update({ cta: e.target.value })} />
      </Field>
      <Field label="More calls to action" hint="Templates the Unleash brief offers as one-tap picks. Each one is checked against your banned words when the reel is written." aside={`${draft.ctaTemplates.length}/${LIMITS.ctaTemplates}`}>
        <ChipListInput
          id="brand-cta-templates"
          values={draft.ctaTemplates}
          onChange={(ctaTemplates) => update({ ctaTemplates })}
          max={LIMITS.ctaTemplates}
          maxLen={LIMITS.cta}
          noun="call to action"
          refuse={(v) => (v.trim().toLowerCase() === draft.cta.trim().toLowerCase() ? 'That is already the button text.' : null)}
          placeholder="Scan the pack, then Enter"
          chipTone="ecto"
          emptyNote="No templates yet. Unleash uses the button text."
        />
      </Field>
      <p className="text-small text-dust">The exported reel draws the logo, name, tagline, call to action and both colours on the end card. The logo is also a small corner bug on every scene.</p>
    </>
  )
}

export function ApprovalSection({ draft, update }: SectionProps) {
  return (
    <div className="flex items-start justify-between gap-5">
      <label htmlFor="brand-approval" className="flex min-w-0 cursor-pointer flex-col gap-1.5 coarse:min-h-11">
        <span className="font-sans text-body font-semibold text-bone">Hold reels for my approval</span>
        <span className="text-small text-ash">
          Every reel exported in Unleash starts as a draft. Someone sends it for review, then a person approves it, rejects it or asks for changes with a reason. Only approved reels can be downloaded or shared. Live shopper replies cannot wait in a queue, so the checker rewrites an unsupported answer instead.
        </span>
      </label>
      <Switch id="brand-approval" checked={draft.requireHumanApproval} onCheckedChange={(v) => update({ requireHumanApproval: v })} className="relative mt-0.5 focus-visible:outline-solid coarse:after:absolute coarse:after:-inset-2 coarse:after:content-['']" />
    </div>
  )
}

export const sectionSummary = {
  identity: (d: BrandDraft) => d.name.trim() || 'Unnamed',
  voice: (d: BrandDraft) => `${plural(d.rules.filter((r) => r.trim()).length, 'rule')} · ${plural(d.approvedPhrases.length, 'phrase')}`,
  guardrails: (d: BrandDraft) => `${d.bannedWords.length} banned · ${plural(d.restrictions.filter((r) => r.trim()).length, 'restriction')}`,
  facts: (d: BrandDraft) => plural(d.facts.filter((f) => f.key.trim() || f.value.trim()).length, 'fact'),
  endcard: (d: BrandDraft) => `${d.tagline.trim() || 'No tagline'} · ${plural(d.ctaTemplates.length + (d.cta.trim() ? 1 : 0), 'CTA')}`,
  approval: (d: BrandDraft) => (d.requireHumanApproval ? 'On' : 'Off'),
} satisfies Record<SectionId, (d: BrandDraft) => string>
