/**
 * Right column: the paper specimen tag (read-only, fills in as data lands) + the editable dossier.
 * Every value says where it came from (Measured, Guess, Offline guess, Yours, Confirmed) in words, never colour alone.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, RefreshCw, Trash2 } from 'lucide-react'
import { PERSONALITY_LIST, getPersonality, buildVoiceConfig } from '@shared/personalities'
import type { Creature, PersonalityId, Product } from '@shared/schemas'
import { Panel } from '@/components/ui/Panel'
import { Chip } from '@/components/ui/Chip'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { FaceSizeSlider } from './AnchorEditor'
import { AutopsyScrub } from './AutopsyScrub'
import { useSpiritStatus } from '@/services/spirit'
import { protocolSteps, type StepId, type StepStatus } from '../lib/protocol'
import { cn } from '@/lib/utils'
import type { SummonController } from '../state/useSummon'
import {
  addFact,
  confirmFact,
  editField,
  factError,
  FIELD_KEYS,
  FIELD_MAX,
  MAX_FACTS,
  removeFact,
  setBrandConfirmed,
  setKeepOriginal,
  setName,
  setPersonality,
  type Draft,
  type FieldKey,
  type Origin,
} from '../lib/draft'
import { backendText, copy, factSourceText, fallbackText, originText, spiritReasonText } from '../lib/copy'
import { autopsyCopy } from '../lib/autopsy'

export function SpecimenLabel({ ctl, className }: { ctl: SummonController; className?: string }) {
  const { state } = ctl
  const d = state.draft
  return (
    <div className={cn('flex flex-col gap-6', className)}>
      <SpecimenTag ctl={ctl} />
      {d && state.accepted ? (
        <Dossier ctl={ctl} d={d} />
      ) : (
        <Protocol ctl={ctl} />
      )}
    </div>
  )
}

/* ───────────── ritual protocol (before the specimen is accepted) ───────────── */

function Protocol({ ctl }: { ctl: SummonController }) {
  const { state, model } = ctl
  const spiritStatus = useSpiritStatus()
  const steps = protocolSteps(state)
  const p = copy.protocol
  const modelLine =
    model.status === 'ready'
      ? p.model.ready(backendText(model.backend)) + (model.fallbackReason ? ` ${copy.modelFallback}.` : '')
      : model.status === 'loading'
        ? p.model.loading
        : p.model.idle
  const spiritLine =
    spiritStatus.routerReachable === null ? p.spirit.unknown : spiritStatus.routerReachable ? p.spirit.reachable : p.spirit.offline
  const detail: Partial<Record<StepId, string>> = { isolate: modelLine, identify: spiritLine }
  return (
    <section aria-labelledby="summon-protocol" className="px-1">
      <h3 id="summon-protocol" className="font-mono text-label uppercase tracking-label text-ash">
        {p.title}
      </h3>
      <ol className="mt-4 flex flex-col">
        {steps.map((s, i) => {
          const last = i === steps.length - 1
          return (
            <li key={s.id} className="relative grid grid-cols-[28px_1fr] gap-x-3 pb-5 last:pb-0" aria-current={s.status === 'active' ? 'step' : undefined}>
              {!last && <span aria-hidden className="absolute top-8 bottom-1 left-[13px] border-l-2 border-dashed border-slab" />}
              <StepMark status={s.status} n={i + 1} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className={cn('font-sans text-body font-semibold', s.status === 'waiting' ? 'text-ash' : 'text-bone')}>{p.steps[s.id].name}</p>
                  <span
                    className={cn(
                      'font-mono text-micro uppercase tracking-label',
                      s.status === 'done' ? 'text-ecto' : s.status === 'failed' ? 'text-candy' : s.status === 'active' ? 'text-[color-mix(in_oklab,var(--color-violet)_55%,var(--color-bone))]' : 'text-dust',
                    )}
                  >
                    {p.status[s.status]}
                  </span>
                </div>
                <p className="mt-1 max-w-[62ch] text-small text-ash">{p.steps[s.id].what}</p>
                {detail[s.id] && <p className="mt-1.5 font-mono text-micro uppercase tracking-label text-dust">{detail[s.id]}</p>}
              </div>
            </li>
          )
        })}
      </ol>
      {state.result && !state.accepted && <p className="mt-5 text-small text-ash">{copy.label.waitingAccept}</p>}
    </section>
  )
}

function StepMark({ status, n }: { status: StepStatus; n: number }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative grid size-7 place-items-center rounded-pill border-2 font-mono text-micro',
        status === 'done' && 'border-ecto bg-ecto text-void',
        status === 'active' && 'border-violet bg-violet/15 text-bone',
        status === 'waiting' && 'border-slab text-dust',
        status === 'failed' && 'border-candy bg-candy/15 text-candy',
      )}
    >
      {status === 'done' ? <Check className="size-3.5" strokeWidth={3} /> : status === 'failed' ? '!' : n}
      {status === 'active' && <span className="absolute -inset-1 rounded-pill border border-violet/60 motion-safe:animate-ping motion-off:hidden" />}
    </span>
  )
}

/* ───────────── paper tag ───────────── */

function SpecimenTag({ ctl }: { ctl: SummonController }) {
  const { state } = ctl
  const r = state.result
  const d = state.draft
  const name = d?.fields.productName.value || (d?.fields.category.value ? capital(d.fields.category.value) : '')
  return (
    <Panel variant="specimen" tape="top" padding="md" className="-rotate-1" aria-labelledby="specimen-tag-title">
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-micro uppercase tracking-label text-void/70">
          Specimen {state.source ? `No. ${String(state.source.id).padStart(3, '0')}` : 'pending'}
        </p>
        {state.source?.kind === 'example' && <DemoTag label="Example" />}
      </div>
      <h2 id="specimen-tag-title" className="mt-2 font-sans text-heading font-semibold text-void">
        {name || (r ? 'Unnamed specimen' : 'No specimen yet')}
      </h2>
      {d?.fields.category.value && d.fields.category.value.toLowerCase() !== name.toLowerCase() && (
        <p className="mt-0.5 text-small text-void/80">
          {d.fields.category.value}
          {d.fields.brand.value && <span> · {d.brandConfirmed ? d.fields.brand.value : `${d.fields.brand.value} (guess)`}</span>}
        </p>
      )}

      {r ? (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t-2 border-dashed border-void/25 pt-3 font-mono text-micro uppercase tracking-label text-void">
          <dt className="text-void/65">{copy.label.backend}</dt>
          <dd>
            {backendText(r.backend)} <TagText origin="measured" onPaper />
          </dd>
          <dt className="text-void/65">{copy.label.area}</dt>
          <dd>{Math.round(r.areaFraction * 100)}% of frame</dd>
          <dt className="text-void/65">{copy.label.colors}</dt>
          <dd>
            <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
              {r.colors.map((c) => (
                <li key={c} className="flex items-center gap-1.5 normal-case">
                  <span aria-hidden className="size-3.5 rounded-pill border-2 border-void" style={{ background: c }} />
                  {c.toUpperCase()}
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      ) : (
        <p className="mt-3 text-small text-void/70">{copy.label.waitingIsolation}</p>
      )}
      {r?.fallbackReason && <p className="mt-3 text-small text-void">{fallbackText(r.fallbackReason)}</p>}
    </Panel>
  )
}

/* ───────────── editable dossier ───────────── */

function Dossier({ ctl, d }: { ctl: SummonController; d: Draft }) {
  const { state, actions } = ctl
  const edit = actions.editDraft
  const busy = state.phase === 'saving'
  // never during the lift-off: the first creature draw compiles shaders synchronously and froze the signature moment
  const live = state.phase === 'specimen' || state.phase === 'saving'
  const pair = usePreviewPair(ctl, d, live)
  return (
    <Panel variant="plain" padding="sm" className="px-4">
      <Accordion type="multiple" defaultValue={['identity', 'autopsy', 'face', 'spirit']}>
        <AccordionItem value="identity">
          <AccordionTrigger>{copy.label.identity}</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-4 pb-2">
              <SpiritStatus ctl={ctl} d={d} />
              {FIELD_KEYS.map((k) => (
                <IdentityField key={k} k={k} d={d} disabled={busy} onChange={(v) => edit((x) => editField(x, k, v))} />
              ))}
              {d.fields.brand.value.trim() && (
                <label className="flex items-center gap-2.5 text-small text-bone">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--color-ecto)]"
                    checked={d.brandConfirmed}
                    disabled={busy}
                    onChange={(e) => edit((x) => setBrandConfirmed(x, e.target.checked))}
                  />
                  {copy.brandConfirm}
                </label>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="facts">
          <AccordionTrigger>
            {copy.label.facts} <span className="ml-2 font-mono text-micro text-dust">{d.facts.length}/{MAX_FACTS}</span>
          </AccordionTrigger>
          <AccordionContent>
            <Facts d={d} edit={edit} disabled={busy} />
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="face">
          <AccordionTrigger>{copy.label.face}</AccordionTrigger>
          <AccordionContent>
            <FacePreview ctl={ctl} d={d} pair={pair} />
          </AccordionContent>
        </AccordionItem>

        {live && (
          <AccordionItem value="autopsy">
            <AccordionTrigger>{autopsyCopy.title}</AccordionTrigger>
            <AccordionContent>
              <AutopsyScrub ctl={ctl} d={d} pair={pair} />
            </AccordionContent>
          </AccordionItem>
        )}

        <AccordionItem value="spirit">
          <AccordionTrigger>{copy.label.spirit}</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-4 pb-2">
              <Field label={copy.creatureName} required>
                <Input value={d.name} maxLength={60} disabled={busy} onChange={(e) => edit((x) => setName(x, e.target.value))} />
              </Field>
              <Field label={copy.personality} hint={copy.personalityFrom[d.personalityOrigin]}>
                <Select value={d.personalityId} disabled={busy} onValueChange={(v) => edit((x) => setPersonality(x, v as PersonalityId))}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PERSONALITY_LIST.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <p className="text-small italic text-ash">"{getPersonality(d.personalityId).tagline}"</p>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="save">
          <AccordionTrigger>{copy.label.save}</AccordionTrigger>
          <AccordionContent>
            <label className="flex items-start justify-between gap-4 pb-2 text-small text-bone">
              <span>
                {copy.keepOriginal}
                <span className="mt-1 block text-ash">{copy.keepOriginalHint}</span>
              </span>
              <Switch checked={d.keepOriginal} disabled={busy} onCheckedChange={(v) => edit((x) => setKeepOriginal(x, v))} aria-label={copy.keepOriginal} />
            </label>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </Panel>
  )
}

function SpiritStatus({ ctl, d }: { ctl: SummonController; d: Draft }) {
  const { state, actions } = ctl
  const [hint, setHint] = useState('')
  const [wait, setWait] = useState(0)
  const retry = state.identify.retryAfterSec
  useEffect(() => {
    if (!retry) return setWait(0)
    setWait(retry)
    const t = setInterval(() => setWait((w) => (w <= 1 ? (clearInterval(t), 0) : w - 1)), 1000)
    return () => clearInterval(t)
  }, [retry])

  if (state.identify.status === 'loading') {
    return <RitualLoader layout="inline" size="sm" label={copy.identifying} detail={copy.identifyDetail} />
  }
  const s = d.spirit
  if (!s) return null
  const offline = s.mode === 'offline'
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={offline ? 'candy' : 'ecto'} size="sm" variant="soft">
          {offline ? copy.spiritOffline : s.mode === 'cache' ? copy.spiritCache : copy.spiritLive}
        </Chip>
        {!s.manual && (
          <StickerButton
            size="md"
            variant="ghost"
            icon={<RefreshCw strokeWidth={1.75} />}
            disabled={wait > 0 || state.phase === 'saving'}
            disabledReason={wait > 0 ? copy.rateLimited(wait) : undefined}
            onClick={() => void actions.identify()}
          >
            {copy.askAgain}
          </StickerButton>
        )}
      </div>
      {offline && (
        <>
          <p className="text-small text-ash">
            {copy.offlineNote} {spiritReasonText(s.fallbackReason)} {copy.offlineWorks}
          </p>
          {wait > 0 && <p className="text-small text-candy">{copy.rateLimited(wait)}</p>}
          <form
            className="flex flex-col items-start gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (hint.trim()) actions.identifyManual(hint.trim())
            }}
          >
            <Field label={copy.manualLabel} hint={copy.manualHint} className="w-full">
              <Input value={hint} maxLength={120} onChange={(e) => setHint(e.target.value)} />
            </Field>
            <StickerButton type="submit" size="md" variant="secondary" disabled={!hint.trim()} disabledReason="Type a few words first">
              {copy.manualSubmit}
            </StickerButton>
          </form>
        </>
      )}
    </div>
  )
}

function IdentityField({ k, d, onChange, disabled }: { k: FieldKey; d: Draft; onChange: (v: string) => void; disabled: boolean }) {
  const f = d.fields[k]
  const brand = k === 'brand'
  const tag: ReactNode = f.origin ? (
    brand && d.brandConfirmed ? (
      <TagText confirmed />
    ) : (
      <TagText origin={f.origin} />
    )
  ) : null
  return (
    <Field label={copy.fields[k]} aside={tag} hint={brand && f.value && !d.brandConfirmed ? copy.brandGuess : undefined}>
      <Input value={f.value} maxLength={FIELD_MAX[k]} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder={k === 'category' ? 'e.g. ketchup bottle' : undefined} />
    </Field>
  )
}

function Facts({ d, edit, disabled }: { d: Draft; edit: (u: (x: Draft) => Draft) => void; disabled: boolean }) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const err = factError(key, value)
  const full = d.facts.length >= MAX_FACTS
  return (
    <div className="flex flex-col gap-4 pb-2">
      {d.facts.length === 0 ? (
        <p className="text-small text-ash">{copy.factsEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {d.facts.map((f) => (
            <li key={f.id} className="rounded-control border border-slab bg-void/50 p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-small text-bone">
                  <span className="font-semibold">{f.key}:</span> {f.value}
                </p>
                <button
                  type="button"
                  aria-label={copy.factRemove(f.key)}
                  disabled={disabled}
                  className="-m-2 grid size-11 shrink-0 place-items-center rounded-control text-ash hover:text-blood"
                  onClick={() => edit((x) => removeFact(x, f.id))}
                >
                  <Trash2 className="size-4" strokeWidth={1.75} />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="font-mono text-micro uppercase tracking-label text-dust">{factSourceText[f.source]}</span>
                {f.needsConfirm && !f.verified && <span className="font-mono text-micro uppercase tracking-label text-candy">{copy.factNeeds}</span>}
                <label className="ml-auto flex min-h-11 items-center gap-2 text-small text-bone">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--color-ecto)]"
                    checked={f.verified}
                    disabled={disabled}
                    onChange={(e) => edit((x) => confirmFact(x, f.id, e.target.checked))}
                  />
                  {f.verified ? (
                    <span className="flex items-center gap-1 font-mono text-micro uppercase tracking-label text-ecto">
                      <Check className="size-3.5" strokeWidth={3} aria-hidden /> Confirmed by you
                    </span>
                  ) : (
                    copy.factConfirm
                  )}
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (err || full) return
          edit((x) => addFact(x, key, value))
          setKey('')
          setValue('')
        }}
      >
        <Field label={copy.factKey} error={err === 'key' ? copy.factKeyTooLong : undefined}>
          <Input value={key} onChange={(e) => setKey(e.target.value)} placeholder="e.g. Size" disabled={disabled || full} />
        </Field>
        <Field label={copy.factValue} error={err === 'value' ? copy.factValueTooLong : undefined}>
          <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 500 ml" disabled={disabled || full} />
        </Field>
        <StickerButton
          type="submit"
          size="md"
          variant="secondary"
          className="self-start"
          disabled={full || !key.trim() || !value.trim() || !!err || disabled}
          disabledReason={full ? copy.factLimit : 'Fill in both boxes first'}
        >
          {copy.factAdd}
        </StickerButton>
      </form>
    </div>
  )
}

/** The throwaway Product/Creature pair behind both live previews (the dossier face and the autopsy's living layer). */
function usePreviewPair(ctl: SummonController, d: Draft, live: boolean) {
  const r = ctl.state.result
  const url = useBlobUrl(r?.cutoutBlob)
  return useMemo(() => (live && r && url ? previewPair(d, url, r.size, r.accent) : null), [live, d, url, r])
}

function FacePreview({ ctl, d, pair }: { ctl: SummonController; d: Draft; pair: ReturnType<typeof usePreviewPair> }) {
  return (
    <div className="flex flex-col gap-4 pb-2">
      <div className="flex items-center gap-4">
        <div className="h-36 w-28 shrink-0 overflow-hidden rounded-control border border-slab bg-void" title={copy.facePreview}>
          {pair && <CreatureThumb creature={pair.creature} product={pair.product} className="h-full w-full" />}
        </div>
        <div className="flex flex-col gap-2 text-small text-ash">
          <p>{copy.facePreview}.</p>
          <p className={d.anchorStatus === 'confirmed' ? 'font-mono text-micro uppercase tracking-label text-ecto' : 'font-mono text-micro uppercase tracking-label text-dust'}>
            {d.anchorStatus === 'confirmed' ? copy.faceConfirmed : d.anchorStatus === 'adjusted' ? 'Adjusted, not confirmed' : 'Suggested, not confirmed'}
          </p>
        </div>
      </div>
      {ctl.inside && <FaceSizeSlider d={d} inside={ctl.inside} onChange={ctl.actions.editDraft} announce={ctl.actions.announce} disabled={ctl.state.phase === 'saving'} />}
    </div>
  )
}

/* ───────────── bits ───────────── */

/** Origin as a worded tag (never colour alone). */
export function TagText({ origin, confirmed, onPaper }: { origin?: Origin; confirmed?: boolean; onPaper?: boolean }) {
  const text = confirmed ? originText.confirmed : origin ? originText[origin] : ''
  const tone = confirmed || origin === 'yours' ? 'ecto' : origin === 'offline' ? 'candy' : origin === 'guess' ? 'violet' : 'neutral'
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-stamp border px-1.5 py-0.5 font-mono text-micro uppercase leading-none tracking-label',
        onPaper
          ? 'border-void/40 text-void/75'
          : tone === 'ecto'
            ? 'border-ecto/50 text-ecto'
            : tone === 'candy'
              ? 'border-candy/50 text-candy'
              : tone === 'violet'
                ? 'border-violet/60 text-[color-mix(in_oklab,var(--color-violet)_55%,var(--color-bone))]'
                : 'border-rune text-ash',
      )}
    >
      {text}
    </span>
  )
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

function useBlobUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) return setUrl(null)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

/** A throwaway Product/Creature for the live face preview (not parsed, never stored). */
export function previewPair(d: Draft, url: string, size: { w: number; h: number }, accent: string): { product: Product; creature: Creature } {
  const preset = getPersonality(d.personalityId)
  const product = {
    id: 'summon_preview',
    name: d.fields.productName.value || 'specimen',
    category: d.fields.category.value || 'specimen',
    cutout: { kind: 'url', url },
    cutoutSize: { w: size.w, h: size.h },
    faceAnchor: d.anchor,
    facts: [],
    isDemo: false,
    createdAt: '',
    updatedAt: '',
  } as unknown as Product
  const creature: Creature = {
    id: 'summon_preview_creature',
    productId: product.id,
    name: d.name || 'Your specimen',
    personalityCardId: d.personalityId,
    sliders: { ...preset.sliders },
    voiceConfig: buildVoiceConfig(preset, preset.sliders, 'en', 'kokoro'),
    appearance: { eyeStyle: preset.animation.eyeStyle, mouthStyle: preset.animation.mouthStyle, accessories: [], accent },
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: false,
    isDemo: false,
    createdAt: '',
    updatedAt: d.personalityId,
  }
  return { product, creature }
}
