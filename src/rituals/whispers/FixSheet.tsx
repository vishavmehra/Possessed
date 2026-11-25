import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Copy, Rocket } from 'lucide-react'
import type { Creature, Product } from '@shared/schemas'
import { NEEDS_FACT_PLACEHOLDER, type FixLine, type WhisperFix } from '@shared/whispers/fix'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, DemoTag, IconButton, Panel, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Stamp, StickerButton, Textarea, toast } from '@/components/ui'
import { C } from './copy'
import { ProductThumb } from './parts'
import { cleanCopy, fixSegments, unleashFixTarget } from './view'

const ROLE: Record<FixLine['role'], string> = { field: 'Field', question: 'Shopper question', statement: 'Line' }
const BEAT: Record<'hook' | 'answer' | 'cta', string> = { hook: 'Hook', answer: 'Answer', cta: 'Call to action' }

/**
 * Whisper-to-Fix (feature N3): the drafted label and product-page lines for one information gap, plus the Customer
 * Q&A reel brief. Every line was vetted by the engine (`draftWhisperFix`); the missing value is the literal
 * placeholder, drawn here as an empty slot. Nothing on this sheet asserts the fact the shoppers are asking for.
 */
export function FixSheet({
  fix,
  products,
  creatures,
  side,
  onClose,
  returnFocusTo,
  announce,
}: {
  fix: WhisperFix | null
  products: Record<string, Product>
  creatures: Creature[]
  side: 'right' | 'bottom'
  onClose: () => void
  returnFocusTo: { current: HTMLElement | null }
  announce: (m: string) => void
}) {
  const navigate = useNavigate()
  const [manual, setManual] = useState<string | null>(null)
  const product = fix ? products[fix.productId] : undefined
  const creature = fix ? creatures.find((c) => c.productId === fix.productId) : undefined
  const target = fix ? unleashFixTarget(fix, creature?.id) : null

  const copy = async (text: string, done: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text)
      setManual(null)
      toast.success(done)
      announce(done)
      return true
    } catch {
      setManual(text)
      toast(C.fixes.copyFallback)
      return false
    }
  }

  return (
    <Sheet
      open={fix !== null}
      onOpenChange={(o) => {
        if (!o) {
          setManual(null)
          onClose()
        }
      }}
    >
      <SheetContent
        side={side}
        className={side === 'bottom' ? 'max-h-[88dvh]' : 'sm:max-w-[520px]'}
        onCloseAutoFocus={(ev) => {
          ev.preventDefault()
          returnFocusTo.current?.focus()
        }}
      >
        <SheetHeader>
          <SheetTitle className="font-sans text-heading">{fix ? C.fix.title(cleanCopy(fix.topicLabel)) : ''}</SheetTitle>
          <SheetDescription>{C.fix.desc}</SheetDescription>
          {fix && (
            <p className="flex items-center gap-2 text-small text-ash">
              <ProductThumb product={product} size={20} />
              <span className="min-w-0 truncate">{product?.name ?? 'Product not in your Crypt'}</span>
              {fix.isDemo && <DemoTag className="ml-1" />}
            </p>
          )}
        </SheetHeader>

        {fix && (
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 pb-8">
            <Panel variant="specimen" tape="top" padding="md" className="mt-3 flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-3">
                <Stamp tone="violet" rotate={-4}>
                  {C.fix.note}
                </Stamp>
                <p className="font-mono text-label uppercase text-void/75">{C.fix.evidence(fix.evidence.count, fix.evidence.unanswered)}</p>
              </div>
              <LineGroup title={C.fix.label} lines={fix.label} empty={C.fix.noLabel} onCopy={(t) => void copy(t, C.fix.copied)} />
              <LineGroup title={C.fix.page} lines={fix.productPage} empty={null} onCopy={(t) => void copy(t, C.fix.copied)} />
            </Panel>

            <section aria-label={C.fix.reel} className="flex flex-col gap-3">
              <h3 className="font-sans text-lead font-semibold text-bone">{C.fix.reel}</h3>
              {fix.reel ? (
                <>
                  <ol className="flex list-none flex-col gap-2.5">
                    {fix.reel.lines.map((l) => (
                      <li key={l.id} className="flex flex-col gap-1 border-l-2 border-rune pl-3">
                        <span className="font-mono text-micro uppercase tracking-label text-dust">{BEAT[l.beat]}</span>
                        <span className="text-small text-bone">{cleanCopy(l.text)}</span>
                      </li>
                    ))}
                  </ol>
                  {fix.reel.requiresApproval && <p className="text-small text-candy">{C.fix.approval}</p>}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StickerButton
                      variant="special"
                      size="sm"
                      icon={<Rocket strokeWidth={1.75} />}
                      disabled={!target}
                      disabledReason={C.fix.noCreature}
                      onClick={async () => {
                        if (!target || !fix.reel) return
                        // The brief also goes to the clipboard, so it can be pasted if Unleash does not fill it in.
                        await copy(fix.reel.brief, C.fix.briefCopied)
                        navigate(target.to, { state: target.state })
                      }}
                    >
                      {C.fix.makeReel}
                    </StickerButton>
                    <StickerButton variant="ghost" size="sm" icon={<Copy strokeWidth={1.75} />} onClick={() => void copy(fix.reel?.brief ?? '', C.fix.briefCopied)}>
                      {C.fix.copyBrief}
                    </StickerButton>
                  </div>
                  {!creature && <p className="text-small text-dust">{C.fix.noCreature}.</p>}
                </>
              ) : (
                <p className="text-small text-ash">{C.fix.noReel}</p>
              )}
            </section>

            {manual !== null && (
              <Textarea readOnly value={manual} aria-label={C.fix.copy} className="font-mono text-small" onFocus={(e) => e.currentTarget.select()} />
            )}

            {fix.notes.length > 0 && (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-small text-ash">
                {fix.notes.map((n) => (
                  <li key={n}>{cleanCopy(n)}</li>
                ))}
              </ul>
            )}

            {fix.rejected.length > 0 && (
              <Accordion type="single" collapsible>
                <AccordionItem value="rejected">
                  <AccordionTrigger className="text-small">{C.fix.rejected(fix.rejected.length)}</AccordionTrigger>
                  <AccordionContent>
                    <p className="mb-2 text-small text-dust">{C.fix.rejectedHint}</p>
                    <ul className="flex list-none flex-col gap-1.5">
                      {fix.rejected.map((r) => (
                        <li key={r.id} className="font-mono text-micro uppercase tracking-label text-ash">
                          {r.surface.replace('_', ' ')} {ROLE[r.role].toLowerCase()}: {r.reasons.map((x) => x.replaceAll('_', ' ')).join(', ')}
                        </li>
                      ))}
                    </ul>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

function LineGroup({ title, lines, empty, onCopy }: { title: string; lines: FixLine[] | null; empty: string | null; onCopy: (text: string) => void }) {
  if (!lines || lines.length === 0) {
    return empty ? (
      <div className="flex flex-col gap-1">
        <h3 className="font-mono text-label uppercase text-void/75">{title}</h3>
        <p className="text-small text-void">{empty}</p>
      </div>
    ) : null
  }
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-mono text-label uppercase text-void/75">{title}</h3>
      <ul className="flex list-none flex-col gap-2">
        {lines.map((l) => (
          <li key={l.id} className="flex items-start justify-between gap-3 border-t-2 border-dashed border-void/25 pt-2 first:border-0 first:pt-0">
            <p className="min-w-0 text-small leading-relaxed text-void [overflow-wrap:anywhere]">
              <span className="sr-only">{ROLE[l.role]}: </span>
              {fixSegments(cleanCopy(l.text), NEEDS_FACT_PLACEHOLDER).map((s, i) =>
                s.kind === 'slot' ? (
                  <span key={i} className="mx-0.5 inline-block rounded-stamp border-2 border-dashed border-candy bg-candy/15 px-1.5 font-mono text-micro uppercase tracking-label text-void">
                    {C.fix.slot}
                  </span>
                ) : (
                  <span key={i}>{s.text}</span>
                ),
              )}
            </p>
            <IconButton label={C.fix.copyLine(l.text.slice(0, 40))} icon={<Copy strokeWidth={1.75} />} size="sm" variant="secondary" tooltip={false} onClick={() => onCopy(l.text)} />
          </li>
        ))}
      </ul>
    </div>
  )
}
