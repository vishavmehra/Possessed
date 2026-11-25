import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Copy, Rocket } from 'lucide-react'
import type { Creature, Product } from '@shared/schemas'
import type { Suggestion, SuggestionKind } from '@shared/whispers'
import { Chip, DemoTag, Panel, StickerButton, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, toast } from '@/components/ui'
import { cn } from '@/lib/utils'
import { C } from './copy'
import { resolveFixProduct } from './fixTarget'
import { FanIn, ProductThumb, QuoteList, Section } from './parts'
import { briefText, cleanCopy } from './view'

const SHOWN = 3
/** Local strings (copy.ts belongs to another owner). Tab triggers are short so three fit at 390px. */
const TAB_LABEL: Record<SuggestionKind, string> = { label: 'Label', product_page: 'Page', marketing: 'Marketing' }
const ACROSS = (n: number) => `Across ${n} products`
const PICK_ONE = (n: number) => `Pick one product first: this idea spans ${n} products`
const DEMO_SR = 'Demo data.'
const KINDS: ReadonlyArray<{ id: SuggestionKind; label: string }> = [
  { id: 'label', label: TAB_LABEL.label },
  { id: 'product_page', label: TAB_LABEL.product_page },
  { id: 'marketing', label: TAB_LABEL.marketing },
]

/** Fix list: label, product page and marketing suggestions. Each one cites the real questions behind it. */
export function SuggestionBoard({
  suggestions,
  products,
  creatures,
  demo,
  tabsVariant = 'tray',
  onOpen,
  announce,
}: {
  suggestions: Suggestion[]
  products: Record<string, Product>
  creatures: Creature[]
  demo: boolean
  tabsVariant?: 'tray' | 'line'
  onOpen: (s: Suggestion) => void
  announce: (msg: string) => void
}) {
  // A fix is shown only when it can cite at least one real question.
  const cited = suggestions.filter((s) => s.evidence.examples.length > 0)
  const groups = KINDS.map((k) => ({ ...k, items: cited.filter((s) => s.kind === k.id) }))
  const firstFull = groups.find((g) => g.items.length > 0)?.id ?? 'label'
  const [tab, setTab] = useState<SuggestionKind>(firstFull)
  const [all, setAll] = useState(false)
  const active = groups.find((g) => g.id === tab)?.items.length ? tab : firstFull
  return (
    <Section title={C.fixes.title} sub={C.fixes.sub} id="fixes" actions={demo ? <DemoTag /> : undefined}>
      <Panel as="div" padding="md" className="flex flex-col gap-5">
        <Tabs value={active} onValueChange={(v) => setTab(v as SuggestionKind)}>
          <TabsList variant={tabsVariant} aria-label={C.fixes.title} className="grid w-full grid-cols-3 gap-1">
            {groups.map((g) => (
              <TabsTrigger key={g.id} value={g.id} className="min-h-11 min-w-0 px-1 text-center leading-tight whitespace-normal sm:px-2">
                {g.label} ({g.items.length})
              </TabsTrigger>
            ))}
          </TabsList>
          {groups.map((g) => (
            <TabsContent key={g.id} value={g.id}>
              {g.items.length === 0 ? (
                <p className="text-body text-ash">{C.fixes.empty}</p>
              ) : (
                <>
                <ul className="flex list-none flex-col divide-y divide-slab">
                  {(all ? g.items : g.items.slice(0, SHOWN)).map((s, i) => (
                    <li key={s.id} className="py-5 first:pt-1 last:pb-0">
                      <FanIn index={i}>
                        <Fix s={s} products={products} creatures={creatures} demo={demo} onOpen={() => onOpen(s)} announce={announce} />
                      </FanIn>
                    </li>
                  ))}
                </ul>
                {g.items.length > SHOWN && (
                  <StickerButton variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)} className="mt-4 coarse:min-h-11">
                    {all ? C.fixes.showLess : C.fixes.showAll(g.items.length)}
                  </StickerButton>
                )}
                </>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </Panel>
    </Section>
  )
}

function Fix({
  s,
  products,
  creatures,
  demo,
  onOpen,
  announce,
}: {
  s: Suggestion
  products: Record<string, Product>
  creatures: Creature[]
  demo: boolean
  onOpen: () => void
  announce: (msg: string) => void
}) {
  const navigate = useNavigate()
  const [manual, setManual] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const target = resolveFixProduct(s)
  const pid = target.kind === 'one' ? target.productId : null
  const crossCount = target.kind === 'many' ? target.count : 0
  const product = pid ? products[pid] : undefined
  const creature = pid ? creatures.find((c) => c.productId === pid) : undefined
  const text = briefText(s.title, s.reelBrief, s.body)

  useEffect(() => {
    if (manual) areaRef.current?.select()
  }, [manual])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setManual(false)
      toast.success(C.fixes.copied)
      announce(C.fixes.copied)
    } catch {
      setManual(true)
      toast(C.fixes.copyFallback)
    }
  }

  return (
    <article className="flex flex-col gap-3" aria-label={demo ? `${cleanCopy(s.title)}, demo data` : cleanCopy(s.title)} data-demo={demo ? 'true' : undefined}>
      <h3 className="min-w-0 font-sans text-lead leading-tight font-semibold text-bone [overflow-wrap:anywhere]">{cleanCopy(s.title)}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <Chip size="sm" variant="outline">
          {s.confidence === 'high' ? 'High' : s.confidence === 'medium' ? 'Medium' : 'Low'} confidence
        </Chip>
      </div>
      {demo && <span className="sr-only">{DEMO_SR}</span>}
      <p className="max-w-[62ch] text-small text-ash">{cleanCopy(s.body)}</p>
      <QuoteList items={s.evidence.examples.slice(0, 2)} />
      <p className="font-mono text-label uppercase text-dust">
        {C.fixes.priority(s.priority)} · {C.fixes.evidence(s.evidence.count)}
      </p>
      <p className="flex items-center gap-2 text-small text-ash">
        {target.kind !== 'many' && <ProductThumb product={product} size={20} />}
        <span className="truncate">{target.kind === 'many' ? ACROSS(crossCount) : (product?.name ?? C.fixes.allProducts)}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        <StickerButton variant="secondary" size="sm" onClick={onOpen} className="coarse:min-h-11">
          {C.fixes.seeQuestions}
        </StickerButton>
        {s.kind === 'marketing' && (
          <>
            <StickerButton
              variant="special"
              size="sm"
              icon={<Rocket strokeWidth={1.75} />}
              disabled={!creature}
              disabledReason={target.kind === 'many' ? PICK_ONE(crossCount) : C.fixes.noCreature}
              className="coarse:min-h-11"
              onClick={() =>
                navigate('/unleash', {
                  state: { whispersBrief: { format: s.reelFormat, text: text.slice(0, 600), productId: pid, creatureId: creature?.id, suggestionId: s.id } },
                })
              }
            >
              {C.fixes.open}
            </StickerButton>
            <StickerButton variant="ghost" size="sm" icon={<Copy strokeWidth={1.75} />} onClick={copy} className="coarse:min-h-11">
              {C.fixes.copy}
            </StickerButton>
          </>
        )}
      </div>
      {!creature && s.kind === 'marketing' && <p className="text-small text-dust">{target.kind === 'many' ? `${PICK_ONE(crossCount)}.` : `${C.fixes.noCreature}.`}</p>}
      {manual && (
        <Textarea
          ref={areaRef}
          readOnly
          value={text}
          aria-label={C.fixes.copy}
          className={cn('max-w-[62ch] font-mono text-small')}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </article>
  )
}
