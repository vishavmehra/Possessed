import { useState } from 'react'
import { Dices, MoonStar, Pointer, RotateCcw } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { Slider } from '@/rituals/lab/ar/labUi'
import { SpiderHero, type SpiderStats } from '@/components/critters/SpiderHero'

/**
 * /lab/critters — the procedural spider on a dark stage. The blocks marked data-silk-anchor are what she
 * slings silk to; the button proves clicks pass through the canvas. Readout = measured JS cost per frame.
 */
export default function CrittersLabPage() {
  const [scale, setScale] = useState(() => (window.innerWidth < 768 ? 1 : 2.6))
  const [speed, setSpeed] = useState(1)
  const [density, setDensity] = useState(1)
  const [maxThreads, setMaxThreads] = useState(140)
  const [follow, setFollow] = useState(true)
  const [still, setStill] = useState(false)
  const [seed, setSeed] = useState(7)
  const [replay, setReplay] = useState(0)
  const [clicks, setClicks] = useState(0)
  const [stats, setStats] = useState<SpiderStats | null>(null)

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-(--gutter) py-8">
      <SectionHeading
        level={1}
        title="Critters"
        description="A procedural spider for the Entrance: eight IK legs on an alternating gait, real catenary silk, orb webs when she settles. Move the cursor, flick it fast near her, or tap her."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel variant="inset" padding="none" className="relative h-[min(76dvh,760px)] min-h-[520px] overflow-hidden">
          <h2 data-silk-anchor className="absolute top-[14%] left-[6%] max-w-[13ch] font-display text-display text-bone">
            Every product just got a soul.
          </h2>
          <Panel data-silk-anchor variant="specimen" padding="sm" className="absolute bottom-[9%] left-[7%] w-56 -rotate-2">
            <p className="font-mono text-label uppercase tracking-label">Specimen 013</p>
            <p className="mt-1 text-small">Araneae possessa. Lives behind the hero. Spins when ignored.</p>
          </Panel>
          <div data-silk-anchor className="absolute right-[8%] bottom-[12%]">
            <StickerButton variant="secondary" onClick={() => setClicks((c) => c + 1)}>
              Click through the silk ({clicks})
            </StickerButton>
          </div>
          <div data-silk-anchor className="absolute top-[10%] right-[9%] flex gap-2">
            <Chip tone="violet">Haunted</Chip>
            <Chip tone="ecto">Alive</Chip>
          </div>
          <SpiderHero
            key={`${seed}-${replay}`}
            className="z-(--z-fx)"
            scale={scale}
            speed={speed}
            followPointer={follow}
            maxThreads={maxThreads}
            silkDensity={density}
            seed={seed}
            reducedMotion={still || undefined}
            onStats={setStats}
          />
        </Panel>

        <Panel as="aside" className="flex flex-col gap-5">
          <SectionHeading level={2} size="heading" title="Controls" />
          <div className="flex flex-col gap-1">
            <Slider label="Scale" value={scale} min={0.6} max={4} step={0.05} onChange={setScale} unit="x" />
            <Slider label="Speed" value={speed} min={0.4} max={2} step={0.05} onChange={setSpeed} unit="x" />
            <Slider label="Silk" value={density} min={0} max={2} step={0.05} onChange={setDensity} unit="x" />
            <Slider label="Max lines" value={maxThreads} min={20} max={300} step={10} onChange={setMaxThreads} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Chip pressed={follow} icon={<Pointer />} onClick={() => setFollow((v) => !v)}>
              Follow pointer
            </Chip>
            <Chip pressed={still} icon={<MoonStar />} onClick={() => setStill((v) => !v)}>
              Reduced motion preview
            </Chip>
          </div>
          <div className="flex flex-wrap gap-2">
            <StickerButton variant="primary" size="sm" icon={<RotateCcw strokeWidth={1.75} />} onClick={() => setReplay((r) => r + 1)}>
              Drop her in again
            </StickerButton>
            <StickerButton variant="ghost" size="sm" icon={<Dices strokeWidth={1.75} />} onClick={() => setSeed((s) => (s * 7919 + 13) % 100003)}>
              New seed
            </StickerButton>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-label uppercase tracking-label" aria-live="off">
            <dt className="text-ash">Frame cost</dt>
            <dd className="text-right text-bone" data-testid="frame-ms">
              {stats ? `${stats.frameMs.toFixed(2)} ms` : still ? 'still' : '...'}
            </dd>
            <dt className="text-ash">Worst frame</dt>
            <dd className="text-right text-bone">{stats ? `${stats.worstMs.toFixed(2)} ms` : '...'}</dd>
            <dt className="text-ash">FPS</dt>
            <dd className="text-right text-bone">{stats ? stats.fps.toFixed(0) : '...'}</dd>
            <dt className="text-ash">Silk lines</dt>
            <dd className="text-right text-bone">{stats ? `${stats.threads} / ${maxThreads}` : '...'}</dd>
            <dt className="text-ash">Webs</dt>
            <dd className="text-right text-bone">{stats?.webs ?? '...'}</dd>
            <dt className="text-ash">Mood</dt>
            <dd className="text-right text-bone">{stats?.mode ?? '...'}</dd>
            <dt className="text-ash">Seed</dt>
            <dd className="text-right text-bone">{seed}</dd>
          </dl>
        </Panel>
      </div>
    </div>
  )
}
