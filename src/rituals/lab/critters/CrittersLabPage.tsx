import { useState } from 'react'
import { Dices, MoonStar, Pointer, RotateCcw } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { Slider } from '@/rituals/lab/ar/labUi'
import { SpiderHero, type CritterKind, type SpiderStats } from '@/components/critters/SpiderHero'
import { viewportScale } from '@/engine/critters/view'

const SPECIES: { id: CritterKind; label: string; note: string }[] = [
  { id: 'spider', label: 'Spider', note: 'Eight IK legs on an alternating tetrapod gait, real catenary silk, orb webs when she settles.' },
  { id: 'roach', label: 'Roach', note: 'Six legs on the tripod gait. Scurries in bursts, flees a fast cursor and slips under the panels.' },
  { id: 'centipede', label: 'Centipede', note: 'Plates follow the head on a rope; a leg pair per plate ripples in a travelling wave. Patrols the edges.' },
  { id: 'gecko', label: 'Gecko', note: 'Four splayed legs in the diagonal trot, an S-curved spine, a swaying tail. Stops to tilt its head.' },
]

/**
 * /lab/critters — every critter species on a dark stage. Blocks marked data-silk-anchor are what the spider slings
 * silk to and what the roach hides under; the button proves clicks pass through the canvas. The readout is the
 * measured JS cost per frame of everything on the stage.
 */
export default function CrittersLabPage() {
  const [species, setSpecies] = useState<CritterKind>('spider')
  const [count, setCount] = useState(1)
  const [scale, setScale] = useState(() => Math.round(viewportScale(window.innerWidth) * 20) / 20)
  const [speed, setSpeed] = useState(1)
  const [density, setDensity] = useState(1)
  const [maxThreads, setMaxThreads] = useState(140)
  const [follow, setFollow] = useState(true)
  const [still, setStill] = useState(false)
  const [seed, setSeed] = useState(7)
  const [replay, setReplay] = useState(0)
  const [clicks, setClicks] = useState(0)
  const [stats, setStats] = useState<SpiderStats | null>(null)
  const spider = species === 'spider'
  const current = SPECIES.find((s) => s.id === species) ?? SPECIES[0]

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-(--gutter) py-8">
      <SectionHeading
        level={1}
        title="Critters"
        description="The procedural creatures that haunt the Entrance. Pick a species, move the cursor, flick it fast near one, or tap it."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel variant="inset" padding="none" className="relative h-[min(76dvh,760px)] min-h-[520px] overflow-hidden">
          <h2 data-silk-anchor className="absolute top-[14%] left-[6%] max-w-[13ch] font-display text-display text-bone">
            Every product just got a soul.
          </h2>
          <Panel data-silk-anchor variant="specimen" padding="sm" className="absolute bottom-[9%] left-[7%] w-56 -rotate-2">
            <p className="font-mono text-label uppercase tracking-label">Specimen 013</p>
            <p className="mt-1 text-small">{current.note}</p>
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
            key={`${species}-${seed}-${replay}`}
            className="z-(--z-fx)"
            species={species}
            count={count}
            scale={scale}
            speed={speed}
            followPointer={follow}
            maxThreads={maxThreads}
            silkDensity={density}
            seed={seed}
            reducedMotion={(spider && still) || undefined}
            onStats={setStats}
          />
        </Panel>

        <Panel as="aside" className="flex flex-col gap-5">
          <SectionHeading level={2} size="heading" title="Controls" />
          <div role="group" aria-label="Species" className="flex flex-wrap gap-2">
            {SPECIES.map((s) => (
              <Chip
                key={s.id}
                pressed={species === s.id}
                onClick={() => {
                  setSpecies(s.id)
                  setStats(null)
                }}
              >
                {s.label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-col gap-1">
            <Slider label="Count" value={count} min={1} max={8} step={1} onChange={setCount} />
            <Slider label="Scale" value={scale} min={0.5} max={3} step={0.05} onChange={setScale} unit="x" />
            <Slider label="Speed" value={speed} min={0.4} max={2} step={0.05} onChange={setSpeed} unit="x" />
            {spider && (
              <>
                <Slider label="Silk" value={density} min={0} max={2} step={0.05} onChange={setDensity} unit="x" />
                <Slider label="Max lines" value={maxThreads} min={20} max={300} step={10} onChange={setMaxThreads} />
              </>
            )}
          </div>
          {spider && (
            <div className="flex flex-wrap gap-2">
              <Chip pressed={follow} icon={<Pointer />} onClick={() => setFollow((v) => !v)}>
                Follow pointer
              </Chip>
              <Chip pressed={still} icon={<MoonStar />} onClick={() => setStill((v) => !v)}>
                Reduced motion preview
              </Chip>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <StickerButton variant="primary" size="sm" icon={<RotateCcw strokeWidth={1.75} />} onClick={() => setReplay((r) => r + 1)}>
              {spider ? 'Drop her in again' : 'Release again'}
            </StickerButton>
            <StickerButton variant="ghost" size="sm" icon={<Dices strokeWidth={1.75} />} onClick={() => setSeed((s) => (s * 7919 + 13) % 100003)}>
              New seed
            </StickerButton>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-label uppercase tracking-label" aria-live="off">
            <dt className="text-ash">Frame cost</dt>
            <dd className="text-right text-bone" data-testid="frame-ms">
              {stats ? `${stats.frameMs.toFixed(2)} ms` : spider && still ? 'still' : '...'}
            </dd>
            <dt className="text-ash">Worst frame</dt>
            <dd className="text-right text-bone" data-testid="worst-ms">
              {stats ? `${stats.worstMs.toFixed(2)} ms` : '...'}
            </dd>
            <dt className="text-ash">FPS</dt>
            <dd className="text-right text-bone">{stats ? stats.fps.toFixed(0) : '...'}</dd>
            {spider && (
              <>
                <dt className="text-ash">Silk lines</dt>
                <dd className="text-right text-bone">{stats ? `${stats.threads} / ${maxThreads * count}` : '...'}</dd>
                <dt className="text-ash">Webs</dt>
                <dd className="text-right text-bone">{stats?.webs ?? '...'}</dd>
              </>
            )}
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
