import { Panel } from '@/components/ui/Panel'
import { DemoTag } from '@/components/ui/Stamp'
import { COPY } from '../copy'
import { HERO } from '../heroSpecimen'

/** Taped paper label at the stage corner: the hero is a demo specimen, so it carries the DemoTag (DESIGN §7). */
export function SpecimenLabel() {
  return (
    <Panel
      as="aside"
      variant="specimen"
      padding="sm"
      tape="tl"
      data-silk-anchor
      aria-label={`${COPY.specimen.number}: ${HERO.name}`}
      className="absolute right-10 bottom-[9%] z-(--z-panel) hidden w-56 rotate-[1.5deg] lg:block xl:right-14"
    >
      <p className="flex items-center justify-between gap-2 font-mono text-micro font-bold text-void/70 uppercase tracking-label">
        {COPY.specimen.number}
        <DemoTag />
      </p>
      <p className="mt-1.5 font-display text-heading leading-tight font-[650] text-void">{HERO.name}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-micro text-void/80 uppercase tracking-label">
        <dt className="text-void/55">Spirit</dt>
        <dd>{COPY.specimen.personality}</dd>
        <dt className="text-void/55">Vessel</dt>
        <dd>{HERO.productName}</dd>
      </dl>
    </Panel>
  )
}
