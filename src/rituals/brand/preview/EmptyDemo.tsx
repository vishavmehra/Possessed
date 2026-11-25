import { useMemo } from 'react'
import { Panel } from '@/components/ui'
import { checkText } from '@shared/guardrails'
import { exampleDraft, toBrandProfile } from '../brandDraft'
import { plainDashes } from '../copy'
import { HighlightedLine } from './PreviewParts'
import { locateFindings, toSegments } from './highlight'

const LINE = 'Fresh from the vat. It is cheap, and it cures colds.'

/** The empty state's hook: the REAL checker run on the example brand, so the rewrite shown here is genuine output, not a mock-up. */
export function EmptyDemo() {
  const { segments, safe } = useMemo(() => {
    const brand = toBrandProfile(exampleDraft('example'))
    const r = checkText(LINE, { facts: [], brand, language: 'en', mode: 'marketing' })
    return { segments: toSegments(LINE, locateFindings(LINE, r.findings ?? [])), safe: plainDashes(r.safeText) }
  }, [])
  return (
    <Panel variant="specimen" tape="tl" annotation="Example, not saved" padding="md" className="rotate-1 self-start">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-micro font-bold uppercase tracking-label text-void/70">A line a creature might write</p>
          <HighlightedLine segments={segments} empty="" onPaper />
        </div>
        <div className="flex flex-col gap-1.5 border-t-2 border-dashed border-void/30 pt-3">
          <p className="font-mono text-micro font-bold uppercase tracking-label text-void/70">With the Sauce Boss example rules, it says</p>
          <p className="text-body font-semibold text-void">{safe}</p>
        </div>
      </div>
    </Panel>
  )
}
