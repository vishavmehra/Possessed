import type { TopicStat, WhisperInsights } from '@shared/whispers'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Panel } from '@/components/ui'
import { C } from './copy'
import { ClusterBody } from './Lists'
import { cleanCopy } from './view'

const UL = 'ml-5 flex list-disc flex-col gap-1.5 marker:text-dust'

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-slab pt-4 first:border-t-0 first:pt-0">
      <h4 className="font-sans text-body font-semibold text-bone">{title}</h4>
      {children}
    </div>
  )
}

/** The method, its honest limits, where the data lives, and the engine's notes on this data. */
function MethodBody({ ins }: { ins: WhisperInsights }) {
  return (
    <div className="flex flex-col gap-4">
      <Block title={C.method.sorting}>
        <p className="max-w-[62ch]">{cleanCopy(ins.method)}</p>
        <p className="max-w-[62ch]">{C.method.sortingBody}</p>
      </Block>
      <Block title={C.method.limits}>
        <ul className={UL}>
          {C.method.limitsList.map((t) => (
            <li key={t} className="max-w-[62ch]">
              {t}
            </li>
          ))}
        </ul>
      </Block>
      <Block title={C.method.data}>
        <ul className={UL}>
          {C.method.dataList.map((t) => (
            <li key={t} className="max-w-[62ch]">
              {t}
            </li>
          ))}
        </ul>
      </Block>
      {ins.notes.length > 0 && (
        <Block title={C.method.notes}>
          <ul className={UL}>
            {ins.notes.map((t) => (
              <li key={t} className="max-w-[62ch]">
                {cleanCopy(t)}
              </li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  )
}

/**
 * "The workings": the grouped-by-wording clusters and the method, folded shut so the page ends on the evidence,
 * not on two more panels. Nothing is hidden for good: both folds open with Enter or Space.
 */
export function MoreDetail({
  ins,
  clusters,
  demo,
  onOpen,
}: {
  ins: WhisperInsights
  clusters: readonly TopicStat[]
  demo: boolean
  onOpen: (id: string, label: string) => void
}) {
  return (
    <section id="more" aria-label={C.more.label} className="min-w-0">
      <Panel padding="md" className="py-2">
        <Accordion type="multiple">
          <AccordionItem value="clusters">
            <AccordionTrigger className="text-lead">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {C.more.clusters} ({clusters.length})
                {demo && <span className="font-mono text-label uppercase text-dust">Demo data</span>}
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <p className="mb-4 max-w-[62ch] text-small text-ash">{C.clusters.sub}</p>
              <ClusterBody clusters={clusters} onOpen={onOpen} />
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="method">
            <AccordionTrigger className="text-lead">{C.more.method}</AccordionTrigger>
            <AccordionContent>
              <MethodBody ins={ins} />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Panel>
    </section>
  )
}
