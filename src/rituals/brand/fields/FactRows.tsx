import { Check, Plus, Trash2 } from 'lucide-react'
import { Chip, IconButton, Input, StickerButton, Switch } from '@/components/ui'
import { cn } from '@/lib/utils'
import { LIMITS, type DraftFact } from '../brandDraft'

/**
 * Product facts the brand stands behind. A VERIFIED fact is the only thing that lets a creature state a claim
 * ("It is vegan."); an unverified one is passed along as a hedged hint and never excuses a claim.
 */
interface Props {
  facts: DraftFact[]
  onChange: (next: DraftFact[]) => void
  errors: Record<string, string>
}

export function FactRows({ facts, onChange, errors }: Props) {
  const full = facts.length >= LIMITS.facts
  const set = (i: number, patch: Partial<DraftFact>) => onChange(facts.map((f, k) => (k === i ? { ...f, ...patch } : f)))

  return (
    <div className="flex flex-col gap-4">
      {facts.length === 0 && <p className="text-small text-dust">No approved facts yet. Creatures will say they do not know and point to the label.</p>}
      <ol className="flex list-none flex-col gap-4">
        {facts.map((f, i) => (
          <li key={i} data-fact-row={i} className="grid grid-cols-1 gap-3 border-l-2 border-slab pl-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`fact-key-${i}`} className="font-mono text-micro uppercase tracking-label text-dust">
                Fact {i + 1} name
              </label>
              <Input id={`fact-key-${i}`} value={f.key} maxLength={LIMITS.factKey} placeholder="Allergens" aria-invalid={errors[`fact-key-${i}`] ? true : undefined} aria-describedby={errors[`fact-key-${i}`] ? `fact-key-${i}-error` : undefined} onChange={(e) => set(i, { key: e.target.value })} />
              {errors[`fact-key-${i}`] && <p id={`fact-key-${i}-error`} className="text-small text-candy">{errors[`fact-key-${i}`]}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`fact-value-${i}`} className="font-mono text-micro uppercase tracking-label text-dust">
                Fact {i + 1} value
              </label>
              <Input id={`fact-value-${i}`} value={f.value} maxLength={LIMITS.factValue} placeholder="Contains milk. Made on lines that also handle nuts." aria-invalid={errors[`fact-value-${i}`] ? true : undefined} aria-describedby={errors[`fact-value-${i}`] ? `fact-value-${i}-error` : undefined} onChange={(e) => set(i, { value: e.target.value })} />
              {errors[`fact-value-${i}`] && <p id={`fact-value-${i}-error`} className="text-small text-candy">{errors[`fact-value-${i}`]}</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
              <div className="flex items-center gap-3 coarse:min-h-11">
                <Switch id={`fact-verified-${i}`} size="sm" checked={f.verified} onCheckedChange={(v) => set(i, { verified: v })} aria-label={`Fact ${i + 1} is verified`} className="focus-visible:outline-solid" />
                <label htmlFor={`fact-verified-${i}`} className="text-small text-bone coarse:flex coarse:min-h-11 coarse:items-center">
                  Verified by the brand
                </label>
                {f.verified ? (
                  <Chip size="sm" tone="neutral" variant="outline" icon={<Check strokeWidth={2.5} />}>
                    Creatures may state it
                  </Chip>
                ) : (
                  <Chip size="sm" tone="candy" variant="outline">
                    Hint only, never a claim
                  </Chip>
                )}
              </div>
              <IconButton label={`Remove fact ${i + 1}`} size="sm" icon={<Trash2 strokeWidth={2} />} onClick={() => onChange(facts.filter((_, k) => k !== i))} className="coarse:size-11" />
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <StickerButton
          id="brand-fact-add"
          variant="secondary"
          size="sm"
          className="coarse:min-h-11"
          icon={<Plus strokeWidth={2} />}
          onClick={() => onChange([...facts, { key: '', value: '', verified: true }])}
          disabled={full}
          disabledReason={`${LIMITS.facts} of ${LIMITS.facts} facts. Remove one to add another.`}
        >
          Add a fact
        </StickerButton>
        <span className={cn('font-mono text-micro tabular-nums', full ? 'text-candy' : 'text-dust')}>
          {facts.length} / {LIMITS.facts}
        </span>
      </div>
    </div>
  )
}
