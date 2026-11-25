import { useState } from 'react'
import { Link } from 'react-router'
import { Wrench } from 'lucide-react'
import type { Product } from '@shared/schemas'
import type { InformationGap, Suggestion } from '@shared/whispers'
import { Chip, DemoTag, Panel, StickerButton } from '@/components/ui'
import { C } from './copy'
import { FanIn, ProductThumb, QuoteList, Section } from './parts'
import { cleanCopy } from './view'

const CONF: Record<InformationGap['confidence'], string> = { low: 'Low confidence', medium: 'Medium confidence', high: 'High confidence' }
const SHOWN = 3
/** Local copy (copy.ts belongs to another owner): nothing repeated yet is not the same as everything answered. */
const NONE_REPEATED = 'No question has been asked twice yet, so nothing counts as a gap. One more shopper asking the same thing will change that.'

/** "What shoppers cannot find": one card per information gap. The first gap is the page's sentence, so the list starts after it. */
export function GapList({
  gaps,
  focalIsGap,
  repeatedQuestions,
  demo = false,
  suggestions,
  products,
  onOpen,
  onDraft,
}: {
  gaps: InformationGap[]
  focalIsGap: boolean
  /** questions asked at least twice in this scope; 0 means an empty list is not proof that every gap is answered */
  repeatedQuestions: number
  /** demo dataset: one DemoTag in the section header instead of one per card */
  demo?: boolean
  suggestions: Suggestion[]
  products: Record<string, Product>
  onOpen: (g: InformationGap) => void
  /** Whisper-to-Fix: draft label, page and reel lines for this gap */
  onDraft: (g: InformationGap) => void
}) {
  const [all, setAll] = useState(false)
  const list = focalIsGap ? gaps.slice(1) : gaps
  const shown = all ? list : list.slice(0, SHOWN)
  const fixFor = (g: InformationGap) => {
    const s = g.suggestionIds.map((id) => suggestions.find((x) => x.id === id)).find((x) => x && x.kind !== 'marketing')
    return s ? cleanCopy(s.title) : null
  }
  return (
    <Section title={C.gaps.title} sub={C.gaps.sub} id="gaps" actions={demo ? <DemoTag /> : undefined}>
      {list.length === 0 ? (
        <p className="text-body text-ash">{focalIsGap ? C.empty.gapsOnlyOne : repeatedQuestions === 0 ? NONE_REPEATED : C.empty.gapsNone}</p>
      ) : (
        <ul className="flex list-none flex-col gap-4">
          {shown.map((g, i) => (
            <li key={g.id}>
              <FanIn index={i}>
                <InsightCard featured={i === 0} gap={g} product={products[g.productId]} fix={fixFor(g)} onOpen={() => onOpen(g)} onDraft={() => onDraft(g)} />
              </FanIn>
            </li>
          ))}
        </ul>
      )}
      {list.length > SHOWN && (
        <StickerButton variant="secondary" size="sm" onClick={() => setAll((v) => !v)} aria-expanded={all} className="self-start coarse:min-h-11">
          {all ? C.gaps.showLess : C.gaps.showMore(list.length)}
        </StickerButton>
      )}
    </Section>
  )
}

function InsightCard({ featured = false, gap, product, fix, onOpen, onDraft }: { featured?: boolean; gap: InformationGap; product: Product | undefined; fix: string | null; onOpen: () => void; onDraft: () => void }) {
  return (
    <Panel as="article" variant={featured ? 'sticker' : 'plain'} padding="md" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3" aria-label={`${gap.topicLabel}: ${gap.count} questions${gap.isDemo ? ", demo data" : ""}`} data-demo={gap.isDemo ? "true" : undefined}>
      {/* the count, labelled, so it never reads as a section number */}
      <p className="flex min-w-12 flex-col items-center gap-1" aria-hidden>
        <span className="font-mono text-heading leading-none text-bone tabular-nums lg:text-title">{gap.count}</span>
        <span className="font-mono text-micro uppercase tracking-label text-dust">asked</span>
      </p>
      <div className="flex min-w-0 flex-col gap-3">
        <h3 className="min-w-0 font-sans text-lead leading-tight font-semibold text-bone [overflow-wrap:anywhere]">{cleanCopy(gap.topicLabel)}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone="candy" size="sm">
            {gap.kind === 'unverified' ? C.gaps.unverified : C.gaps.open}
          </Chip>
          <Chip size="sm" variant="outline">
            {CONF[gap.confidence]}
          </Chip>
        </div>
        {gap.isDemo && <span className="sr-only">{C.demo.sr}</span>}
        <p className="flex items-center gap-2 text-small text-ash">
          <ProductThumb product={product} size={24} />
          <span className="truncate">{product?.name ?? 'Product not in your Crypt'}</span>
        </p>
        <QuoteList items={gap.examples.slice(0, 2)} />
        {fix && (
          <p className="text-small text-bone">
            <span className="font-mono text-label uppercase text-dust">{C.gaps.nextFix} </span>
            {fix}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StickerButton variant="secondary" size="sm" icon={<Wrench strokeWidth={1.75} />} onClick={onDraft} className="coarse:min-h-11">
            {C.fix.draft}
          </StickerButton>
          <StickerButton variant="ghost" size="sm" onClick={onOpen} className="coarse:min-h-11">
            {C.gaps.seeAll(gap.count)}
          </StickerButton>
          <Link to="/brand" className="inline-flex min-h-11 items-center text-small text-ash underline decoration-rune underline-offset-4 hover:text-bone">
            {C.gaps.addFact}
          </Link>
        </div>
      </div>
    </Panel>
  )
}
