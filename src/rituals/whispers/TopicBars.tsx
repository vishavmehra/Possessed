import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, TriangleAlert } from 'lucide-react'
import type { TopicStat } from '@shared/whispers'
import { Chip, Panel, StickerButton, ToggleGroup, ToggleGroupItem } from '@/components/ui'
import { cn } from '@/lib/utils'
import { C } from './copy'
import { Section, useGrown } from './parts'
import { TREND_TEXT, UI_CATEGORIES, categoryOf, plural, toBars, type Bar, type UiCategory } from './view'

const SHOWN = 8
/** gap marks are not colour alone: icon + text + this hatch */
const HATCH = 'repeating-linear-gradient(135deg, var(--color-candy) 0 3px, color-mix(in oklab, var(--color-candy) 55%, var(--color-crypt)) 3px 6px)'

type SortKey = 'count' | 'label' | 'share'

/** Ranked bars (or a real table) of the named topics. One baseline at 0, value at the bar end, gaps marked by icon + text + hatch. */
export function TopicBars({
  topics,
  gapTopicIds,
  category,
  onCategory,
  onOpen,
  fresh,
}: {
  topics: readonly TopicStat[]
  gapTopicIds: ReadonlySet<string>
  category: UiCategory | null
  onCategory: (c: UiCategory | null) => void
  onOpen: (id: string, label: string) => void
  /** Live wall: questions per topic that arrived during this Live session */
  fresh?: ReadonlyMap<string, number>
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [all, setAll] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'count', dir: 'desc' })
  const grown = useGrown()

  const perCategory = useMemo(() => {
    const m = new Map<UiCategory, number>()
    for (const t of topics) m.set(categoryOf(t.category), (m.get(categoryOf(t.category)) ?? 0) + t.count)
    return m
  }, [topics])
  const visible = useMemo(() => (category ? topics.filter((t) => categoryOf(t.category) === category) : topics), [topics, category])
  const bars = useMemo(() => toBars(visible, gapTopicIds), [visible, gapTopicIds])
  const barList = all ? bars : bars.slice(0, SHOWN)
  // Small samples carry no percentages: drop the column instead of showing an empty, unsortable one.
  const hasShare = bars.some((b) => b.sharePct !== null)

  const rows = useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...bars].sort((a, b) => {
      if (sort.key === 'label') return a.label.localeCompare(b.label) * dir
      if (sort.key === 'share') return ((a.sharePct ?? -1) - (b.sharePct ?? -1)) * dir || a.label.localeCompare(b.label)
      return (a.count - b.count) * dir || a.label.localeCompare(b.label)
    })
  }, [bars, sort])
  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'label' ? 'asc' : 'desc' }))

  return (
    <Section
      title={C.topics.title}
      sub={C.topics.sub}
      id="topics"
      actions={
        <ToggleGroup type="single" value={view} aria-label="Topic view" onValueChange={(v) => (v === 'chart' || v === 'table') && setView(v)}>
          <ToggleGroupItem value="chart" className="coarse:h-11">
            {C.topics.chart}
          </ToggleGroupItem>
          <ToggleGroupItem value="table" className="coarse:h-11">
            {C.topics.table}
          </ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <Panel padding="md" className="flex flex-col gap-4">
        <ul className="flex list-none flex-wrap gap-1.5" aria-label="Topic categories">
          <li>
            <Chip pressed={category === null} onClick={() => onCategory(null)} size="sm" className="coarse:h-11">
              {C.topics.all}
            </Chip>
          </li>
          {UI_CATEGORIES.filter((c) => perCategory.has(c.id)).map((c) => (
            <li key={c.id}>
              <Chip pressed={category === c.id} onClick={() => onCategory(category === c.id ? null : c.id)} size="sm" className="coarse:h-11">
                {c.label} {perCategory.get(c.id)}
              </Chip>
            </li>
          ))}
        </ul>

        {bars.length === 0 ? (
          <p className="text-body text-ash">{C.topics.empty}</p>
        ) : view === 'chart' ? (
          <>
            <ol className="flex list-none flex-col" aria-label={C.topics.title}>
              {barList.map((b) => (
                <li key={b.id}>
                  <BarRow bar={b} grown={grown} fresh={fresh?.get(b.id) ?? 0} onOpen={() => onOpen(b.id, b.label)} />
                </li>
              ))}
            </ol>
            {bars.length > SHOWN && (
              <StickerButton variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)} className="self-start coarse:min-h-11">
                {all ? C.topics.showLess : C.topics.showAll(bars.length)}
              </StickerButton>
            )}
          </>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[300px] border-collapse text-left text-small">
              <caption className="sr-only">{C.topics.tableLabel}</caption>
              <thead>
                <tr className="border-b border-slab font-mono text-label uppercase text-dust">
                  <Th label={C.topics.colTopic} sorted={sort.key === 'label' ? sort.dir : null} onSort={() => sortBy('label')} />
                  <Th label={C.topics.colQuestions} sorted={sort.key === 'count' ? sort.dir : null} onSort={() => sortBy('count')} align="right" />
                  {hasShare && <Th label={C.topics.colShare} sorted={sort.key === 'share' ? sort.dir : null} onSort={() => sortBy('share')} align="right" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id} className="border-b border-slab/70 last:border-0">
                    <th scope="row" className="px-2 py-1 font-normal">
                      <button type="button" onClick={() => onOpen(b.id, b.label)} className="min-h-9 text-left text-bone underline decoration-rune underline-offset-4 hover:decoration-bone coarse:min-h-11">
                        {b.label}
                      </button>
                      {(b.gap || TREND_TEXT[b.trend]) && (
                        <span className="flex flex-wrap gap-x-2 font-mono text-micro uppercase tracking-label text-dust">
                          {b.gap && <span className="text-candy">{C.topics.open}</span>}
                          {TREND_TEXT[b.trend] && <span>{TREND_TEXT[b.trend]}</span>}
                        </span>
                      )}
                    </th>
                    <td className="px-2 py-1 text-right font-mono text-bone tabular-nums">{b.count}</td>
                    {hasShare && <td className="px-2 py-1 text-right font-mono text-ash tabular-nums">{b.sharePct === null ? '' : `${b.sharePct}%`}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Section>
  )
}

function Th({ label, sorted, onSort, align }: { label: string; sorted: 'asc' | 'desc' | null; onSort: () => void; align?: 'right' }) {
  return (
    <th scope="col" aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'} className={cn('px-2 py-1 font-normal', align === 'right' && 'text-right')}>
      <button type="button" onClick={onSort} className={cn('inline-flex min-h-9 items-center gap-1 uppercase hover:text-bone coarse:min-h-11', sorted && 'text-bone')}>
        {label}
        {sorted === 'asc' ? <ArrowUp className="size-3.5" aria-hidden /> : sorted === 'desc' ? <ArrowDown className="size-3.5" aria-hidden /> : null}
      </button>
    </th>
  )
}

function BarRow({ bar, grown, fresh, onOpen }: { bar: Bar; grown: boolean; fresh: number; onOpen: () => void }) {
  const trend = TREND_TEXT[bar.trend]
  const value = bar.sharePct === null ? `${bar.count}` : `${bar.count} · ${bar.sharePct}%`
  return (
    <button
      type="button"
      onClick={onOpen}
      // Label in Name: the visible text first, in order (topic, count and share, gap, trend, fresh), then the spelled-out count
      aria-label={`${bar.label} ${value}${bar.gap ? ` ${C.topics.open}` : ''}${trend ? ` ${trend}` : ''}${fresh > 0 ? ` ${C.live.fresh(fresh)}` : ''}. ${plural(bar.count, 'question')}${bar.sharePct === null ? '' : `, ${bar.sharePct} percent`}. Open the questions.`}
      className="group grid w-full gap-1.5 rounded-control px-2 py-2 text-left transition-colors hover:bg-tomb focus-visible:bg-tomb coarse:min-h-12"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-small text-bone">{bar.label}</span>{' '}
        <span className="font-mono text-label whitespace-nowrap text-bone tabular-nums">{value}</span>
      </span>{' '}
      <span aria-hidden className="relative block h-2.5 border-l border-rune">
        <span
          className="absolute inset-y-0 left-0 origin-left rounded-r-[4px] transition-[transform,width] duration-[450ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-off:transition-none"
          style={{
            width: `${Math.max(bar.width * 100, 1.5)}%`,
            transform: `scaleX(${grown ? 1 : 0})`,
            background: bar.gap ? HATCH : 'var(--color-violet)',
          }}
        />
      </span>
      {(bar.gap || trend || fresh > 0) && (
        <span className="flex flex-wrap items-center gap-x-3 font-mono text-micro uppercase tracking-label text-dust">
          {bar.gap && (
            <span className="inline-flex items-center gap-1 text-candy">
              <TriangleAlert className="size-3" strokeWidth={2} aria-hidden />
              {C.topics.open}
            </span>
          )}{' '}
          {trend && <span>{trend}</span>}{' '}
          {fresh > 0 && (
            <span key={fresh} className="text-ecto motion-safe:animate-[pulse_1.2s_ease-out_2] motion-off:animate-none">
              {C.live.fresh(fresh)}
            </span>
          )}
        </span>
      )}
    </button>
  )
}
