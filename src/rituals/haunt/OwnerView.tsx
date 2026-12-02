/**
 * /haunt/:id, the owner's side. One focal point: the shopper experience running live inside a phone frame that stands
 * on a candle-lit shop shelf, the title taped against its bezel. Every control (QR seal, label kit, tracking target,
 * placement, whispers) lives in a tabbed rail beside the stage.
 */
import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { Copy, Download } from 'lucide-react'
import type { BrandProfile, Creature, Product } from '@shared/schemas'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { useMediaQuery } from '@/components/ui/hooks'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { duration, ease, stagger } from '@/styles/motion'
import { LabelKitPanel } from './LabelKitPanel'
import { PublishPanel } from './PublishPanel'
import { usePublish } from './usePublish'
import { OwnerIdentity, PlacementPanel, QrSeal, TargetPanel, WhisperPeek, useQrSeal } from './OwnerPanels'
import { ShopperExperience } from './ShopperExperience'
import { usePlacement, useStoredTarget } from './useHauntData'

const DESCRIPTION = 'Print the seal on the package. A shopper scans it, the creature climbs onto the label and answers only from its facts.'
const SHORT_DESCRIPTION = 'Print the seal. A shopper scans it and the creature answers from its label.'

/** Environment behind the phone: one candle pool around its base. Decoration only. */
function ShelfScene() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute top-1/3 -right-8 -bottom-6 -left-8">
      <div className="absolute inset-x-0 bottom-[12%] h-full bg-[radial-gradient(ellipse_50%_46%_at_50%_100%,color-mix(in_oklab,var(--color-candy)_20%,transparent),transparent_72%)] midnight:opacity-60" />
    </div>
  )
}

export function OwnerView({ creature, product, brand }: { creature: Creature; product: Product; brand: BrandProfile | null }) {
  const lg = useMediaQuery('(min-width: 1024px)')
  const md = useMediaQuery('(min-width: 768px)')
  const { target, setTarget } = useStoredTarget(product)
  const targetAspect = target?.info ? target.info.width / target.info.height : product.cutoutSize.w / product.cutoutSize.h
  const pl = usePlacement(creature, product, targetAspect)
  // a creature made on this device opens on other phones only once published: the seal then carries its shelf id
  const local = !product.isDemo && !creature.isDemo
  const pub = usePublish(creature, product, local)
  const seal = useQrSeal(creature, pub.record?.id)
  const publishPanel = local ? <PublishPanel creature={creature} product={product} url={seal.url} pub={pub} /> : null

  const identity = <OwnerIdentity creature={creature} product={product} />
  const labelKit = <LabelKitPanel creature={creature} product={product} origin={seal.origin} publicId={pub.record?.id} localOnly={local && !pub.record} />
  const targetPanel = <TargetPanel product={product} target={target} onTarget={setTarget} />
  const placement = (
    <PlacementPanel
      placement={pl.placement}
      creatureAspect={pl.creatureAspect}
      targetAspect={targetAspect}
      isCustom={pl.isCustom}
      update={pl.update}
      reset={pl.reset}
    />
  )
  const peek = <WhisperPeek product={product} />
  const experience = (className: string) => (
    <ShopperExperience creature={creature} product={product} brand={brand} mode="preview" placement={pl.placement} className={className} />
  )
  const heading = (
    <SectionHeading
      level={1}
      size={md ? 'display' : 'title'}
      title={`Haunt ${creature.name}`}
      description={<span className="block max-w-[40ch]">{md ? DESCRIPTION : SHORT_DESCRIPTION}</span>}
    />
  )

  if (!md) {
    // phone: the experience itself is the stage, then one panel at a time; Download sits in a sticky bar above the dock
    return (
      <div data-placement-scale={pl.placement.scale.toFixed(2)} className="space-y-5 px-(--gutter) pt-3 pb-28">
        {heading}
        <Panel variant="inset" padding="none" className="overflow-hidden">
          {experience('h-[62dvh] min-h-[34rem]')}
        </Panel>
        <Tabs defaultValue="seal">
          <TabsList aria-label="Haunt settings" className="w-full">
            <TabsTrigger value="seal" className="min-h-11">
              Seal
            </TabsTrigger>
            <TabsTrigger value="target" className="min-h-11">
              Target
            </TabsTrigger>
            <TabsTrigger value="place" className="min-h-11">
              Placement
            </TabsTrigger>
            <TabsTrigger value="whispers" className="min-h-11">
              Whispers
            </TabsTrigger>
          </TabsList>
          <TabsContent value="seal" className="space-y-4 pt-4">
            <QrSeal product={product} seal={seal} barOwnsDownload />
            {publishPanel}
            {labelKit}
            {identity}
          </TabsContent>
          <TabsContent value="target" className="pt-4">
            {targetPanel}
          </TabsContent>
          <TabsContent value="place" className="pt-4">
            {placement}
          </TabsContent>
          <TabsContent value="whispers" className="pt-4">
            {peek}
          </TabsContent>
        </Tabs>
        <div className="fixed inset-x-0 bottom-(--shell-inset-bottom) z-(--z-hud) flex gap-2 border-t-2 border-slab bg-crypt px-(--gutter) py-2">
          <StickerButton
            block
            className="min-w-0 flex-1"
            icon={<Download strokeWidth={1.75} />}
            onClick={seal.downloadPng}
            disabled={!seal.qr}
            disabledReason="The seal is still being made"
          >
            Download QR (PNG)
          </StickerButton>
          <StickerButton
            variant="secondary"
            className="shrink-0"
            icon={<Copy strokeWidth={1.75} />}
            onClick={() => void seal.copyLink()}
            disabled={!seal.url}
            disabledReason="No link yet"
          >
            Copy link
          </StickerButton>
        </div>
      </div>
    )
  }

  // the specimen tag is taped to the phone's lower-left edge and hangs out into the gap under the title, off the creature
  const phone = (className: string, screen: string) => (
    <div className={cn('relative', className)}>
      <ShelfScene />
      <div className="relative rounded-dialog border-3 border-bone bg-ink p-2.5 shadow-hard-lg">
        <div className="relative overflow-hidden rounded-card border border-slab">{experience(screen)}</div>
      </div>
      <Panel variant="specimen" padding="none" tape="top" className="absolute right-full bottom-28 w-44 translate-x-3 -rotate-3 px-3 pt-3 pb-2">
        <p className="truncate font-mono text-label font-bold uppercase tracking-label text-void">{creature.name}</p>
        <p className="font-mono text-micro uppercase tracking-label text-void/70">Shopper view · test mode</p>
      </Panel>
    </div>
  )

  // the controls: one rail, three tabs. `split` lays a tab's two panels side by side (tablet width)
  const rail = (split: boolean) => {
    const pane = cn('pt-4', split ? 'grid grid-cols-2 items-start gap-6' : 'space-y-6')
    const tabs: Array<{ value: string; label: string; body: ReactNode }> = [
      {
        value: 'seal',
        label: 'Seal',
        body: (
          <>
            <QrSeal product={product} seal={seal} />
            {publishPanel}
            {labelKit}
          </>
        ),
      },
      {
        value: 'fit',
        label: 'Fit',
        body: (
          <>
            {targetPanel}
            {placement}
          </>
        ),
      },
      { value: 'whispers', label: 'Whispers', body: peek },
    ]
    return (
      <Tabs defaultValue="seal">
        <TabsList aria-label="Haunt settings" className="w-full">
          {tabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="min-h-11 flex-1">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((t) => (
          <TabsContent key={t.value} value={t.value} className={t.value === 'whispers' ? 'pt-4' : pane}>
            {t.body}
          </TabsContent>
        ))}
      </Tabs>
    )
  }

  const col = (i: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: duration.panel, delay: i * stagger.loose, ease: ease.out },
  })

  if (!lg) {
    return (
      <div data-placement-scale={pl.placement.scale.toFixed(2)} className="space-y-8 px-(--gutter) pt-4 pb-12">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-6">
          {heading}
          {identity}
        </div>
        <div className="relative flex justify-center pt-2 pb-10">
          {phone('w-full max-w-[400px]', 'h-[min(760px,calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom)-4rem))] min-h-[36rem]')}
        </div>
        {rail(true)}
      </div>
    )
  }

  // lg: the stage zone (title overlapping the phone's top-left bezel, phone on the lit shelf) and the tabbed rail
  return (
    <div
      data-placement-scale={pl.placement.scale.toFixed(2)}
      className="grid grid-cols-[minmax(0,1fr)_minmax(340px,400px)] items-start gap-8 px-(--gutter) pt-4 pb-12 2xl:grid-cols-[minmax(0,1fr)_minmax(360px,420px)]"
    >
      <motion.section {...col(0)} aria-label="Shopper preview" className="sticky top-[calc(var(--shell-inset-top)+1rem)] min-w-0">
        <div className="relative flex items-start pb-8">
          <div className="relative w-[42%] shrink-0 space-y-6 pt-6 pr-6 pl-2">
            {heading}
            {identity}
          </div>
          {phone(
            'w-full max-w-[420px] 2xl:max-w-[480px] mr-auto',
            'h-[min(780px,calc(100dvh-var(--shell-inset-top)-5rem))] min-h-[34rem]',
          )}
        </div>
      </motion.section>
      <motion.div {...col(1)} className="min-w-0">
        {rail(false)}
      </motion.div>
    </div>
  )
}
