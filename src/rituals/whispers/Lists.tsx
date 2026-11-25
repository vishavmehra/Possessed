import { useState } from 'react'
import type { Language, Product } from '@shared/schemas'
import type { Faq, LanguageCounts, RecentWhisper, TopicStat } from '@shared/whispers'
import { Chip, DemoTag, Panel, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui'
import { C } from './copy'
import { DateText, FanIn, LangChip, ProductThumb, QuestionText, Section, TextButton } from './parts'
import { cleanCopy, plural, type ConcernRow } from './view'

const dominant = (l: LanguageCounts): Language => (['en', 'hi', 'hinglish'] as const).reduce((best, k) => (l[k] > l[best] ? k : best), 'en' as Language)

/** Worries (safety, authenticity) and purchase hesitations, from `insights.concerns`. Emerging = rising or new, said in text. */
export function ConcernList({ rows, demo, onOpen }: { rows: readonly ConcernRow[]; demo: boolean; onOpen: (id: string, label: string) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, 3)
  return (
    <Section title={C.concerns.title} sub={C.concerns.sub} id="concerns" actions={demo ? <DemoTag /> : undefined}>
      {rows.length === 0 ? (
        <p className="text-body text-ash">{C.concerns.empty}</p>
      ) : (
        <Panel padding="md">
          <ul className="flex list-none flex-col divide-y divide-slab">
            {shown.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto min-w-0 font-sans text-body font-semibold text-bone [overflow-wrap:anywhere]">{r.label}</h3>
                  <span className="font-mono text-label text-bone tabular-nums">{r.value}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip size="sm" variant="outline">
                    {r.kind}
                  </Chip>
                  {r.emerging && (
                    <Chip size="sm" tone="candy">
                      {C.concerns.emerging}
                      {r.trend ? `: ${r.trend.toLowerCase()}` : ''}
                    </Chip>
                  )}
                  {!r.emerging && r.trend && (
                    <Chip size="sm" variant="outline">
                      {r.trend}
                    </Chip>
                  )}
                  {r.unanswered > 0 && (
                    <Chip size="sm" tone="candy" variant="outline">
                      {C.faqs.unanswered(r.unanswered)}
                    </Chip>
                  )}
                </div>
                <QuestionText question={r.representative} language={dominant(r.languages)} className="text-ash" />
                <TextButton onClick={() => onOpen(r.id, r.label)}>{C.gaps.seeAll(r.count)}</TextButton>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {rows.length > 3 && (
        <TextButton onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? C.concerns.showLess : C.concerns.showAll(rows.length)}
        </TextButton>
      )}
    </Section>
  )
}

/** The clusters list (bare: it lives inside a fold). Named from the words the questions share, plus the Unsorted bucket. */
export function ClusterBody({ clusters, onOpen }: { clusters: readonly TopicStat[]; onOpen: (id: string, label: string) => void }) {
  if (clusters.length === 0) return <p className="text-body text-ash">{C.clusters.empty}</p>
  return (
    <ul className="flex list-none flex-col divide-y divide-slab">
      {clusters.map((t) => {
        const label = cleanCopy(t.kind === 'other' ? C.topics.unsorted : t.label)
        return (
          <li key={t.id} className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="mr-auto min-w-0 font-sans text-body font-semibold text-bone [overflow-wrap:anywhere]">{label}</h4>
              <span className="font-mono text-label text-bone tabular-nums">{plural(t.count, 'question')}</span>
            </div>
            <QuestionText question={t.representative} language={dominant(t.languages)} className="text-ash" />
            <TextButton onClick={() => onOpen(t.id, label)}>{C.gaps.seeAll(t.count)}</TextButton>
          </li>
        )
      })}
    </ul>
  )
}

function FaqBody({ faqs }: { faqs: readonly Faq[] }) {
  const list = faqs.slice(0, 3)
  if (list.length === 0) return <p className="text-body text-ash">{C.faqs.empty}</p>
  return (
    <ul className="flex list-none flex-col divide-y divide-slab">
      {list.map((f, i) => {
        const lang = dominant(f.languages)
        return (
          <li key={f.id} className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
            <FanIn index={i} className="flex flex-col gap-2">
              <QuestionText question={f.question} language={lang} className="text-body" />
              <div className="flex flex-wrap items-center gap-2">
                <Chip size="sm" tone="violet">
                  {C.faqs.times(f.count)}
                </Chip>
                <Chip size="sm" variant="outline">
                  {C.faqs.ways(f.variants)}
                </Chip>
                {f.unanswered > 0 && (
                  <Chip size="sm" tone="candy">
                    {C.faqs.unanswered(f.unanswered)}
                  </Chip>
                )}
              </div>
              {f.examples.length > 1 && (
                <details className="group text-small text-ash">
                  <summary className="inline-flex min-h-8 cursor-pointer items-center text-small text-ash underline decoration-rune underline-offset-4 hover:text-bone coarse:min-h-11">Every wording</summary>
                  <ul className="mt-2 flex list-none flex-col gap-1.5">
                    {f.examples.map((q) => (
                      <li key={q} className="border-l-2 border-rune pl-3">
                        <QuestionText question={q} language={lang} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </FanIn>
          </li>
        )
      })}
    </ul>
  )
}

function RecentBody({ recent, products }: { recent: readonly RecentWhisper[]; products: Record<string, Product> }) {
  if (recent.length === 0) return <p className="text-body text-ash">{C.recent.empty}</p>
  return (
    <ol className="flex list-none flex-col divide-y divide-slab" aria-label={C.recent.title}>
      {recent.slice(0, 8).map((r) => {
        const p = products[r.productId]
        return (
          <li key={r.id} data-demo={r.isDemo ? '' : undefined} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <DateText iso={r.createdAt} />
              <LangChip language={r.language} />
            </div>
            <QuestionText question={r.question} language={r.language} />
            <p className="flex items-center gap-2 text-small text-ash">
              <ProductThumb product={p} size={20} />
              <span className="truncate">{p?.name ?? 'Product not in your Crypt'}</span>
              <span aria-hidden className="text-rune">
                /
              </span>
              <span className="truncate">{cleanCopy(r.topicLabel)}</span>
            </p>
          </li>
        )
      })}
    </ol>
  )
}

/** Repeated questions and the newest ones in ONE board (two tabs), so the page does not stack near-identical panels. */
export function AskedBoard({ faqs, recent, products, demo }: { faqs: readonly Faq[]; recent: readonly RecentWhisper[]; products: Record<string, Product>; demo: boolean }) {
  const hasFaqs = faqs.length > 0
  const [tab, setTab] = useState<'repeat' | 'latest'>(hasFaqs ? 'repeat' : 'latest')
  const active = tab === 'repeat' && !hasFaqs ? 'latest' : tab
  return (
    <Section title={C.asked.title} sub={C.asked.sub} id="asked" actions={demo ? <DemoTag /> : undefined}>
      <Panel padding="md" className="flex flex-col gap-4">
        <Tabs value={active} onValueChange={(v) => setTab(v === 'latest' ? 'latest' : 'repeat')}>
          <TabsList className="grid w-full grid-cols-2" aria-label={C.asked.title}>
            <TabsTrigger value="repeat" className="coarse:min-h-11">
              {C.asked.repeat} ({Math.min(faqs.length, 3)})
            </TabsTrigger>
            <TabsTrigger value="latest" className="coarse:min-h-11">
              {C.asked.latest} ({Math.min(recent.length, 8)})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="repeat" className="pt-4">
            <FaqBody faqs={faqs} />
          </TabsContent>
          <TabsContent value="latest" className="pt-4">
            <RecentBody recent={recent} products={products} />
          </TabsContent>
        </Tabs>
      </Panel>
    </Section>
  )
}