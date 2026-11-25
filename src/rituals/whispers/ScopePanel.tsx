import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Product } from '@shared/schemas'
import { Panel, RadioGroup, Sigil, RadioGroupItem, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, ToggleGroup, ToggleGroupItem } from '@/components/ui'
import { useSfx } from '@/engine/audio'
import { cn } from '@/lib/utils'
import { C } from './copy'
import { ProductThumb } from './parts'
import type { Dataset } from './view'

export interface ProductOption {
  id: string
  name: string
  count: number
  product: Product | undefined
}

const ALL = '__all'

/** Local copy (copy.ts belongs to another owner). */
const SCROLL_HINT = (shown: number, total: number) => `Showing ${shown} of ${total} products, scroll for more`
/** fade the last rows out while more rows wait below (a mask, so the text never gets a gradient fill) */
const FADE_MASK = 'linear-gradient(to bottom, black calc(100% - 36px), transparent)'

/** Measures a scroller: does it overflow, is it at the end, how many rows are fully in view. */
function useScrollCue(rowCount: number, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [cue, setCue] = useState({ overflow: false, atEnd: true, visibleRows: 0 })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const box = el.getBoundingClientRect()
    let visibleRows = 0
    for (const row of el.querySelectorAll('label')) {
      const r = row.getBoundingClientRect()
      if (r.top >= box.top - 1 && r.bottom <= box.bottom + 1) visibleRows++
    }
    const overflow = el.scrollHeight > el.clientHeight + 1
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2
    setCue((c) => (c.overflow === overflow && c.atEnd === atEnd && c.visibleRows === visibleRows ? c : { overflow, atEnd, visibleRows }))
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!enabled || !el) return
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [enabled, rowCount, measure])
  return { ref, cue, measure }
}

export interface ScopeProps {
  layout: 'rail' | 'row' | 'sheet'
  dataset: Dataset
  liveCount: number
  demoCount: number
  /** set when Dexie could not be read: the Live segment is disabled and says why */
  liveDisabledReason?: string
  onDataset: (d: Dataset) => void
  productId: string | undefined
  options: ProductOption[]
  allCount: number
  onProduct: (id: string | undefined) => void
  children?: ReactNode
}

/** Data source + product. Desktop rail, tablet row, mobile sheet: same controls, three arrangements. */
export function ScopePanel(p: ScopeProps) {
  const play = useSfx()
  const labelId = useId()
  const scroll = useScrollCue(p.options.length, p.layout === 'rail')
  const source = (
    <div className="flex flex-col gap-2">
      <p id={labelId} className="font-mono text-label uppercase text-dust">
        {C.scope.source}
      </p>
      <ToggleGroup
        type="single"
        value={p.dataset}
        aria-label={C.scope.source}
        onValueChange={(v) => {
          if (v !== 'live' && v !== 'demo') return
          play('uiPress')
          p.onDataset(v)
        }}
      >
        <ToggleGroupItem value="live" disabled={Boolean(p.liveDisabledReason)} className="coarse:h-11">
          {C.scope.live} ({p.liveCount})
        </ToggleGroupItem>
        <ToggleGroupItem value="demo" className="coarse:h-11">
          {C.scope.demo} ({p.demoCount})
        </ToggleGroupItem>
      </ToggleGroup>
      {p.liveDisabledReason && <p className="text-small text-candy">{p.liveDisabledReason}</p>}
    </div>
  )

  const value = p.productId ?? ALL
  const productSelect = (
    <div className="flex flex-col gap-2">
      <p className="font-mono text-label uppercase text-dust">{C.scope.product}</p>
      <Select value={value} onValueChange={(v) => p.onProduct(v === ALL ? undefined : v)}>
        <SelectTrigger aria-label={C.scope.product} className="coarse:h-12">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>
            {C.scope.allProducts} ({p.allCount})
          </SelectItem>
          {p.options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name} ({o.count})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

  if (p.layout === 'sheet') {
    return (
      <div className="flex flex-col gap-6">
        {source}
        {productSelect}
        {p.children}
      </div>
    )
  }
  if (p.layout === 'row') {
    return (
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        {source}
        <div className="min-w-[240px] flex-1 sm:max-w-sm">{productSelect}</div>
        {p.children}
      </div>
    )
  }

  return (
    <Panel as="section" aria-label="Scope" padding="md" className="flex flex-col gap-6">
      {source}
      <div className="flex flex-col gap-2">
        <p className="font-mono text-label uppercase text-dust">{C.scope.product}</p>
        <RadioGroup value={value} onValueChange={(v) => p.onProduct(v === ALL ? undefined : v)} aria-label={C.scope.product} className="-mx-4 max-h-[min(44dvh,400px)] grid-cols-[minmax(0,1fr)] gap-0.5 overflow-y-auto px-2.5 py-1" ref={scroll.ref} onScroll={scroll.measure} style={scroll.cue.overflow && !scroll.cue.atEnd ? { maskImage: FADE_MASK, WebkitMaskImage: FADE_MASK } : undefined}>
          <Row id={ALL} selected={value === ALL} name={C.scope.allProducts} count={p.allCount} />
          {p.options.map((o) => (
            <Row key={o.id} id={o.id} selected={value === o.id} name={o.name} count={o.count} product={o.product} />
          ))}
        </RadioGroup>
        {scroll.cue.overflow && !scroll.cue.atEnd && (
          <p aria-hidden className="font-mono text-micro uppercase tracking-label text-dust">
            {SCROLL_HINT(Math.min(p.options.length, Math.max(0, scroll.cue.visibleRows - 1)), p.options.length)}
          </p>
        )}
      </div>
      {p.children}
    </Panel>
  )
}

function Row({ id, selected, name, count, product }: { id: string; selected: boolean; name: string; count: number; product?: Product }) {
  const uid = useId()
  return (
    <label htmlFor={uid} className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-1.5 py-1 transition-colors hover:bg-tomb', selected && 'bg-tomb')}>
      <RadioGroupItem id={uid} value={id} />
      {id === ALL ? (
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-stamp bg-void">
          <Sigil name="whispers" size={18} strokeWidth={1.5} className="text-dust" />
        </span>
      ) : <ProductThumb product={product} size={32} />}
      <span className={cn('min-w-0 flex-1 truncate text-small', selected ? 'font-semibold text-bone' : 'text-ash')}>{name}</span>
      <span className="font-mono text-label text-dust tabular-nums">{count}</span>
    </label>
  )
}
