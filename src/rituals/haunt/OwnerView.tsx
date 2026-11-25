/**
 * /haunt/:id, the owner's side: the shopper experience running live inside a phone frame (focal point), the QR seal
 * that goes on the package, the tracking target, where the creature sits on the label, and what shoppers ask.
 */
import { motion } from 'motion/react'
import { Copy, Download } from 'lucide-react'
import type { BrandProfile, Creature, Product } from '@shared/schemas'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { useMediaQuery } from '@/components/ui/hooks'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { duration, ease, stagger } from '@/styles/motion'
import { LabelKitPanel } from './LabelKitPanel'
import { OwnerIdentity, PlacementPanel, QrSeal, TargetPanel, WhisperPeek, useQrSeal } from './OwnerPanels'
import { ShopperExperience } from './ShopperExperience'
import { usePlacement, useStoredTarget } from './useHauntData'

export function OwnerView({ creature, product, brand }: { creature: Creature; product: Product; brand: BrandProfile | null }) {
  const lg = useMediaQuery('(min-width: 1024px)')
  const md = useMediaQuery('(min-width: 768px)')
  const { target, setTarget } = useStoredTarget(product)
  const targetAspect = target?.info ? target.info.width / target.info.height : product.cutoutSize.w / product.cutoutSize.h
  const pl = usePlacement(creature, product, targetAspect)
  const seal = useQrSeal(creature)

  const identity = <OwnerIdentity creature={creature} product={product} />
  const labelKit = <LabelKitPanel creature={creature} product={product} origin={seal.origin} />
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
      size={lg ? 'title' : 'display'}
      title={`Haunt ${creature.name}`}
      description="Print the seal on the package. A shopper scans it, the creature climbs onto the label and answers only from its facts."
    />
  )

  if (!md) {
    // phone: the experience itself is the stage, then one panel at a time; Download sits in a sticky bar above the dock
    return (
      <div data-placement-scale={pl.placement.scale.toFixed(2)} className="space-y-5 px-(--gutter) pt-3 pb-28">
        {heading}
        <Panel variant="inset" padding="none" className="overflow-hidden">
          {experience('h-[64dvh] min-h-[32rem]')}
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

  const qr = <QrSeal product={product} seal={seal} />

  // the specimen tag is taped to the phone's top-right corner and hangs out past the frame, off the creature
  const phone = (
    <div className="relative mx-auto w-full max-w-[400px] lg:mx-0 lg:max-w-[420px] 2xl:max-w-[460px]">
      <div className="rounded-dialog border-3 border-bone bg-ink p-2.5 shadow-hard-lg">
        <div className="relative overflow-hidden rounded-card border border-slab">
          {experience('h-[min(780px,calc(100dvh-var(--shell-inset-top)-3rem))] min-h-[36rem]')}
        </div>
      </div>
      <Panel variant="specimen" padding="none" tape="top" className="absolute top-16 left-full w-44 -translate-x-12 rotate-3 px-3 pt-3 pb-2">
        <p className="truncate font-mono text-label font-bold uppercase tracking-label text-void">{creature.name}</p>
        <p className="font-mono text-micro uppercase tracking-label text-void/70">Shopper view · test mode</p>
      </Panel>
    </div>
  )

  const col = (i: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: duration.panel, delay: i * stagger.loose, ease: ease.out },
  })

  if (!lg) {
    return (
      <div data-placement-scale={pl.placement.scale.toFixed(2)} className="space-y-8 px-(--gutter) pt-4 pb-12">
        {heading}
        {phone}
        <div className="grid grid-cols-2 gap-6">
          <div className="space-y-6">
            {qr}
            {labelKit}
            {peek}
          </div>
          <div className="space-y-6">
            {identity}
            {targetPanel}
            {placement}
          </div>
        </div>
      </div>
    )
  }

  // lg: narrow left rail, the phone hugs it (left of centre) and the tag hangs into the gap on its right
  return (
    <div
      data-placement-scale={pl.placement.scale.toFixed(2)}
      className="grid grid-cols-[minmax(240px,290px)_minmax(0,1fr)_minmax(300px,360px)] items-start gap-6 px-(--gutter) pt-6 pb-12 2xl:grid-cols-[minmax(260px,320px)_minmax(0,1fr)_minmax(320px,380px)] 2xl:gap-10"
    >
      <motion.div {...col(1)} className="space-y-6">
        {heading}
        {identity}
        {placement}
      </motion.div>
      <motion.div {...col(0)} className="sticky top-[calc(var(--shell-inset-top)+1rem)] min-w-0">
        {phone}
      </motion.div>
      <motion.div {...col(2)} className="space-y-6">
        {qr}
        {labelKit}
        {targetPanel}
        {peek}
      </motion.div>
    </div>
  )
}
