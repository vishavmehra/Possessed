import type { Product } from '@shared/schemas'
import type { WhisperQuestion } from '@shared/whispers'
import { Chip, DemoTag, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui'
import { C } from './copy'
import { DateText, LangChip, ProductThumb, QuestionText } from './parts'
import { cleanCopy } from './view'

export interface Evidence {
  title: string
  /** where the list comes from: a gap, a fix, a topic */
  subtitle?: string
  questions: WhisperQuestion[]
}

/**
 * The real questions behind a gap, a fix or a topic. The row count equals the number on the card that opened it
 * (the engine tests that questionsFor / questionsForEvidence match the counts).
 */
export function EvidenceSheet({
  evidence,
  products,
  side,
  onClose,
  returnFocusTo,
}: {
  evidence: Evidence | null
  products: Record<string, Product>
  side: 'right' | 'bottom'
  onClose: () => void
  /** the element that opened the sheet (a controlled Radix dialog has no Trigger to hand focus back to) */
  returnFocusTo: { current: HTMLElement | null }
}) {
  const open = evidence !== null
  const list = evidence?.questions ?? []
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={side}
        className={side === 'bottom' ? 'max-h-[88dvh]' : 'sm:max-w-[460px]'}
        onCloseAutoFocus={(ev) => {
          ev.preventDefault()
          returnFocusTo.current?.focus()
        }}
      >
        <SheetHeader>
          <SheetTitle className="text-heading font-sans">{evidence ? cleanCopy(evidence.title) : ''}</SheetTitle>
          <SheetDescription>
            {evidence?.subtitle ? `${cleanCopy(evidence.subtitle)} · ` : ''}
            {C.evidence.count(list.length)}
          </SheetDescription>
          {list.length > 0 && list.every((q) => q.isDemo) && <DemoTag className="mt-1 self-start" />}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          {list.length === 0 ? (
            <p className="text-body text-ash">{C.empty.questions}</p>
          ) : (
            <ol className="flex list-none flex-col divide-y divide-slab" aria-label="Questions">
              {list.map((q) => {
                const p = products[q.productId]
                return (
                  <li key={q.id} data-demo={q.isDemo ? "" : undefined} className="flex flex-col gap-2 py-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <DateText iso={q.createdAt} />
                      <LangChip language={q.language} />
                      {q.unanswered && (
                        <Chip size="sm" tone="candy">
                          {C.evidence.unanswered}
                        </Chip>
                      )}
                    </div>
                    <QuestionText question={q.question} language={q.language} />
                    <p className="flex items-center gap-2 text-small text-ash">
                      <ProductThumb product={p} size={20} />
                      <span className="truncate">{p?.name ?? 'Product not in your Crypt'}</span>
                    </p>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
