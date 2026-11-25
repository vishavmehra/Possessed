import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, Camera, Play, Plus, Trash2, Upload, Wand2 } from 'lucide-react'
import { type PersonalityId } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import { HoloCard } from '@/cards/HoloCard'
import { PersonalityCard, PersonalityDeck } from '@/cards/PersonalityCard'
import { ArchetypeGlyph, GLYPHS } from '@/cards/glyphs'
import { UtilityCluster } from '@/components/layout/UtilityCluster'
import {
  Chip,
  DemoTag,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ErrorState,
  Field,
  GlitchText,
  IconButton,
  Input,
  KineticTitle,
  Marquee,
  Meter,
  Panel,
  PermissionState,
  RadioGroup,
  RadioGroupItem,
  RitualLoader,
  SectionHeading,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Sigil,
  SIGIL_NAMES,
  Slider,
  Stamp,
  StickerButton,
  StickerLink,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  Label,
  WithTooltip,
  toast,
  toastUndo,
  type SigilName,
} from '@/components/ui'
import { contrastRatio, midnightPalette, palette, type PaletteName } from '@/styles/tokens'
import { useMidnight } from '@/state/session'
import { router } from '@/app/routes'

/**
 * /lab: the bench index (every engine sandbox) + the living style guide. Everything below renders the real kit
 * components from src/components/ui and src/cards; nothing here is a picture of a component.
 */

type Bench = { path: string; name: string; purpose: string; sigil: SigilName; area: string }
const KNOWN_BENCHES: Bench[] = [
  { path: 'creature', name: 'Creature bench', purpose: 'Rig, eyes, 9 visemes, emotions, poke, sleep, Midnight', sigil: 'possess', area: 'engine/rig · creature' },
  { path: 'voice', name: 'Voice and lip-sync', purpose: 'Speech engines, viseme timeline, mic input, HD voice', sigil: 'whispers', area: 'engine/voice' },
  { path: 'vision', name: 'Vision', purpose: 'Isolate the product, extract identity, place the face anchor', sigil: 'summon', area: 'engine/vision' },
  { path: 'fusion', name: 'Fusion', purpose: 'Cut plans, stitched geometry, seam checks', sigil: 'stitch', area: 'engine/fusion' },
  { path: 'reel', name: 'Reel renderer', purpose: 'Deterministic frames, captions, MP4 export', sigil: 'unleash', area: 'engine/reel' },
  { path: 'ar', name: 'AR haunt', purpose: 'Target compile, anchoring, honest fallbacks', sigil: 'haunt', area: 'engine/ar' },
  { path: 'fx', name: 'FX kit', purpose: 'Ritual circle, smoke, lightning, seams, quality tiers', sigil: 'mark', area: 'components/fx3d' },
  { path: 'interactions', name: 'Interactions', purpose: 'Ghost Light, Ouija prompt, Summon by Scream', sigil: 'seance', area: 'components/interactions' },
  { path: 'sfx', name: 'Sound', purpose: 'Procedural sfx, ambience beds, music, ducking', sigil: 'specimen', area: 'engine/audio' },
]

// The router is the source of truth: every `lab/*` route is listed, known ones with a description first.
const BENCHES: Bench[] = (router.routes[0]?.children ?? [])
  .map((r) => r.path)
  .filter((p): p is string => typeof p === 'string' && p.startsWith('lab/'))
  .map((p) => p.slice(4))
  .map((path) => KNOWN_BENCHES.find((b) => b.path === path) ?? { path, name: path[0]!.toUpperCase() + path.slice(1), purpose: 'Engine sandbox', sigil: 'lab' as const, area: `rituals/lab/${path}` })
  .sort((a, b) => (KNOWN_BENCHES.indexOf(a) + 1 || 99) - (KNOWN_BENCHES.indexOf(b) + 1 || 99))

const KIT_SECTIONS = [
  ['palette', 'Palette'],
  ['type', 'Type'],
  ['buttons', 'Buttons'],
  ['chips', 'Chips and stamps'],
  ['surfaces', 'Surfaces'],
  ['cards', 'Cards'],
  ['states', 'States'],
  ['inputs', 'Inputs'],
  ['overlays', 'Overlays and feedback'],
  ['motion', 'Motion and text'],
  ['icons', 'Sigils and glyphs'],
] as const

const ROLES: Record<PaletteName, string> = {
  void: 'canvas',
  crypt: 'panels',
  tomb: 'raised, hover',
  slab: 'subtle line',
  rune: 'main line',
  ink: 'keylines, slabs',
  bone: 'text, paper',
  ash: 'secondary text',
  dust: 'tertiary text',
  ecto: 'primary action, life',
  violet: 'selection, magic',
  candy: 'warning, recoverable',
  blood: 'destructive, cursed',
}

export default function LabPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-16 px-(--gutter) pt-8 pb-24 lg:pt-12">
      <header className="grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <SectionHeading
          level={1}
          size="display"
          title="The Lab"
          description="Every engine sandbox, plus the living kit that screens are built from. Everything below renders the real components in the current theme."
        />
        <Panel variant="specimen" tape="tr" padding="md" className="rotate-[0.6deg]">
          <p className="font-mono text-label uppercase tracking-label">Bench check</p>
          <p className="mt-2 text-small">Flip Midnight Mode and reduced motion here; the whole page re-themes live.</p>
          <UtilityCluster size="md" className="mt-3 w-fit rounded-pill bg-crypt p-1" />
        </Panel>
      </header>

      <Sandboxes />

      <section aria-labelledby="kit" className="flex flex-col gap-8">
        <SectionHeading id="kit" level={2} size="title" title="Living kit" description="Import from @/components/ui and @/cards. Rules live in docs/DESIGN_DIRECTION.md." />
        <nav aria-label="Kit sections" className="-mx-(--gutter) flex gap-2 overflow-x-auto px-(--gutter) pb-1 lg:flex-wrap">
          {KIT_SECTIONS.map(([id, label]) => (
            <a key={id} href={`#kit-${id}`} className="shrink-0 rounded-pill border border-slab bg-crypt px-3.5 py-2 text-small text-ash transition-colors hover:border-rune hover:text-bone">
              {label}
            </a>
          ))}
        </nav>
        <PaletteSection />
        <TypeSection />
        <ButtonsSection />
        <ChipsSection />
        <SurfacesSection />
        <CardsSection />
        <StatesSection />
        <InputsSection />
        <OverlaysSection />
        <MotionSection />
        <IconsSection />
      </section>
    </div>
  )
}

function Sandboxes() {
  return (
    <section aria-labelledby="benches" className="flex flex-col gap-5">
      <SectionHeading id="benches" level={2} size="title" title="Engine benches" description="Visual QA sandboxes owned by each engine. Not product screens." />
      <ol className="divide-y divide-slab overflow-hidden rounded-panel border border-slab bg-crypt">
        {BENCHES.map((s, i) => (
          <li key={s.path}>
            <Link
              to={`/lab/${s.path}`}
              className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-4 transition-colors hover:bg-tomb md:grid-cols-[4rem_auto_minmax(0,1fr)_14rem_auto] md:px-6"
            >
              <span className="hidden font-mono text-label whitespace-nowrap text-dust md:block">No. {String(i + 1).padStart(2, '0')}</span>
              <span className="grid size-10 place-items-center rounded-sticker border border-rune text-ash transition-colors group-hover:border-ecto group-hover:text-ecto">
                <Sigil name={s.sigil} size={20} />
              </span>
              <span className="min-w-0">
                <span className="block text-heading text-bone">{s.name}</span>
                <span className="block text-small text-ash">{s.purpose}</span>
              </span>
              <span className="hidden font-mono text-label text-dust md:block">{s.area}</span>
              <span className="flex items-center gap-1 font-mono text-label text-ash group-hover:text-ecto">
                <span className="hidden sm:inline">/lab/{s.path}</span>
                <ArrowUpRight className="size-4" strokeWidth={1.75} aria-hidden />
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

function KitSection({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={`kit-${id}`} aria-labelledby={`kit-${id}-h`} className="scroll-mt-24 border-t border-slab pt-8">
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <h3 id={`kit-${id}-h`} className="text-heading text-bone">
            {title}
          </h3>
          {note && <p className="mt-2 max-w-[38ch] text-small text-ash">{note}</p>}
        </div>
        <div className="flex min-w-0 flex-col gap-8">{children}</div>
      </div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-micro uppercase tracking-label text-dust">{label}</p>
      <div className="flex flex-wrap items-center gap-4">{children}</div>
    </div>
  )
}

function PaletteSection() {
  const midnight = useMidnight()
  const p = midnight ? midnightPalette : palette
  return (
    <KitSection id="palette" title="Palette" note={`Showing ${midnight ? 'Midnight Mode' : 'the default theme'}. Contrast is measured against void. Use names, never hex.`}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {(Object.keys(ROLES) as PaletteName[]).map((k) => {
          const ratio = contrastRatio(p[k], p.void)
          return (
            <li key={k} className="flex flex-col overflow-hidden rounded-sticker border border-slab bg-crypt">
              <span aria-hidden className="h-16 border-b border-slab" style={{ background: `var(--color-${k})` }} />
              <span className="flex flex-col gap-0.5 p-3">
                <span className="font-mono text-label text-bone">{k}</span>
                <span className="text-small text-ash">{ROLES[k]}</span>
                <span className="font-mono text-micro text-dust">
                  {p[k]} · {ratio.toFixed(1)}:1
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    </KitSection>
  )
}

function TypeSection() {
  const rows: Array<[string, string, string]> = [
    ['font-display text-hero', 'Entrance only', 'Possessed'],
    ['font-display text-display', 'page title', 'Operating Table'],
    ['font-display text-title', 'section, creature name', 'Ketch-Up the Undying'],
    ['text-heading', 'component heading', 'Personality controls'],
    ['text-lead', 'intro', 'Two objects. One questionable experiment.'],
    ['text-body', 'body', 'Shoppers asked whether the sauce is vegan. The label does not say.'],
    ['text-small', 'secondary', 'Saved to this device only.'],
    ['font-mono text-label uppercase tracking-label', 'IDs, stats, status', 'Specimen 0042 · drama 82'],
    ['font-mono text-micro uppercase', 'absolute floor', 'Demo data'],
  ]
  return (
    <KitSection id="type" title="Type" note="Unbounded for display, Space Grotesk for interface, Space Mono for facts. One display size per view.">
      <ul className="flex flex-col divide-y divide-slab">
        {rows.map(([cls, use, sample]) => (
          <li key={cls} className="grid gap-2 py-4 md:grid-cols-[16rem_minmax(0,1fr)] md:items-baseline">
            <span className="flex flex-col font-mono text-micro text-dust">
              <span className="text-ash">{cls}</span>
              <span>{use}</span>
            </span>
            <span className={`${cls} min-w-0 break-words text-bone`}>{sample}</span>
          </li>
        ))}
      </ul>
    </KitSection>
  )
}

function ButtonsSection() {
  const [loading, setLoading] = useState(false)
  const [pinned, setPinned] = useState(false)
  return (
    <KitSection id="buttons" title="Buttons" note="One primary per screen. Disabled CTAs keep focus and say why. Buttons click softly (uiPress) unless the action has its own sound.">
      <Row label="variant">
        <StickerButton icon={<Sigil name="summon" size={18} />}>Primary</StickerButton>
        <StickerButton variant="special" icon={<Wand2 strokeWidth={1.75} />}>
          Special
        </StickerButton>
        <StickerButton variant="secondary">Secondary</StickerButton>
        <StickerButton variant="ghost">Ghost</StickerButton>
        <StickerButton variant="danger" icon={<Trash2 strokeWidth={1.75} />}>
          Exorcise
        </StickerButton>
      </Row>
      <Row label="size">
        <StickerButton size="sm" variant="secondary">
          Small
        </StickerButton>
        <StickerButton size="md" variant="secondary">
          Medium
        </StickerButton>
        <StickerButton size="lg" variant="secondary">
          Large
        </StickerButton>
      </Row>
      <Row label="state">
        <StickerButton
          variant="secondary"
          loading={loading}
          loadingLabel="Separating…"
          onClick={() => {
            setLoading(true)
            window.setTimeout(() => setLoading(false), 1600)
          }}
        >
          Click to load
        </StickerButton>
        <StickerButton disabled disabledReason="Choose two creatures first">
          Stitch them together
        </StickerButton>
        <StickerLink to="/crypt" variant="ghost" trailingIcon={<ArrowUpRight strokeWidth={1.75} />}>
          Link to the Crypt
        </StickerLink>
      </Row>
      <Row label="IconButton (label required, pressed for toggles)">
        <IconButton label="Add creature" icon={<Plus strokeWidth={1.75} />} variant="secondary" />
        <IconButton label="Play line" icon={<Play strokeWidth={1.75} />} variant="primary" />
        <IconButton label="Pin this creature" icon={<Sigil name="specimen" />} pressed={pinned} onClick={() => setPinned((m) => !m)} />
        <IconButton label="Delete" icon={<Trash2 strokeWidth={1.75} />} variant="danger" />
      </Row>
    </KitSection>
  )
}

const TONES = ['neutral', 'ecto', 'violet', 'candy', 'blood', 'bone'] as const

function ChipsSection() {
  const [hook, setHook] = useState<'question' | 'shock' | 'joke'>('shock')
  const [tags, setTags] = useState(['vegan?', 'spice level', 'bottle size'])
  return (
    <KitSection id="chips" title="Chips and stamps" note="Chips carry metadata and filters. Stamps are rare punctuation, at most two per view. DemoTag is mandatory on demo data.">
      {(['soft', 'solid', 'outline'] as const).map((variant) => (
        <Row key={variant} label={`Chip ${variant}`}>
          {TONES.map((tone) => (
            <Chip key={tone} tone={tone} variant={variant}>
              {tone}
            </Chip>
          ))}
        </Row>
      ))}
      <Row label="filter toggles (pressed) and removable">
        {(['question', 'shock', 'joke'] as const).map((h) => (
          <Chip key={h} pressed={hook === h} onClick={() => setHook(h)}>
            {h}
          </Chip>
        ))}
        {tags.map((t) => (
          <Chip key={t} tone="bone" onRemove={() => setTags((all) => all.filter((x) => x !== t))} removeLabel={`Remove ${t}`}>
            {t}
          </Chip>
        ))}
        {tags.length === 0 && (
          <button type="button" className="text-small text-ash underline underline-offset-4 hover:text-bone" onClick={() => setTags(['vegan?', 'spice level', 'bottle size'])}>
            Restore tags
          </button>
        )}
      </Row>
      <Row label="Stamp tones and DemoTag">
        <Stamp tone="blood">Cursed</Stamp>
        <Stamp tone="violet" rotate={3}>
          Fused
        </Stamp>
        <Stamp tone="ecto" rotate={-2}>
          Exported
        </Stamp>
        <Stamp tone="candy">Fictional proposal</Stamp>
        <Stamp tone="bone" rotate={5}>
          Specimen
        </Stamp>
        <DemoTag />
      </Row>
    </KitSection>
  )
}

function SurfacesSection() {
  return (
    <KitSection id="surfaces" title="Surfaces" note="Cards only for real objects. Specimen paper holds facts. Inset wells hold stages, cameras and drop zones.">
      <div className="grid gap-6 md:grid-cols-2">
        <Panel annotation="plain">
          <p className="text-heading text-bone">Plain panel</p>
          <p className="mt-1 text-small text-ash">The default surface: crypt on void, a quiet line.</p>
        </Panel>
        <Panel variant="sticker" accent="violet" annotation="sticker">
          <p className="text-heading text-bone">Sticker panel</p>
          <p className="mt-1 text-small text-ash">For the one featured object. Bone edge, hard slab.</p>
        </Panel>
        <Panel variant="specimen" tape="top" annotation="specimen">
          <p className="font-mono text-label uppercase tracking-label">Specimen 0042</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
            <dt className="font-mono text-micro uppercase">Category</dt>
            <dd>Condiment bottle</dd>
            <dt className="font-mono text-micro uppercase">Material</dt>
            <dd>Squeezable plastic</dd>
          </dl>
        </Panel>
        <Panel variant="inset" annotation="inset" className="grid min-h-36 place-items-center">
          <span className="font-mono text-label uppercase tracking-label text-dust">Stage well</span>
        </Panel>
        <Panel variant="glass" annotation="glass (sparingly)" className="md:col-span-2">
          <p className="text-small text-ash">Glass only over a live stage, never stacked.</p>
        </Panel>
      </div>
    </KitSection>
  )
}

function CardsSection() {
  const [picked, setPicked] = useState<PersonalityId | null>('dramatic-diva')
  const [cursed, setCursed] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const shy = getPersonality('shy-ghost')
  return (
    <KitSection id="cards" title="Cards" note="PersonalityCard renders a preset from @shared/personalities. Tilt follows pointer or finger; reduced motion shows a static foil. Selection is aria-pressed plus a check, never colour alone.">
      <div className="flex flex-wrap items-center gap-6">
        <label className="flex items-center gap-3 text-small text-bone">
          <Switch checked={cursed} onCheckedChange={setCursed} />
          Show Cursed variants
        </label>
        <label className="flex items-center gap-3 text-small text-bone">
          <Switch checked={unlocked} onCheckedChange={setUnlocked} disabled={!cursed} />
          Cursed unlocked (10 creatures)
        </label>
        <span className="font-mono text-label text-dust">picked: {picked ?? 'none'}</span>
      </div>
      <PersonalityDeck value={picked} onChange={setPicked} showCursed={cursed} cursedUnlocked={unlocked} />
      <Row label="HoloCard shell (Codex entry, calling card)">
        <HoloCard accent="var(--color-ecto)" foil="ectoplasm" className="max-w-60">
          <span className="flex aspect-[5/7] flex-col justify-between p-4">
            <span className="flex items-start justify-between">
              <span className="font-mono text-micro uppercase text-dust">Codex 007</span>
              <DemoTag />
            </span>
            <span className="grid place-items-center text-ecto">
              <ArchetypeGlyph name={shy.archetypeGlyph} size={64} strokeWidth={1.4} />
            </span>
            <span>
              <span className="block font-display text-[1.0625rem] text-bone">Lumen the Lamp</span>
              <span className="block text-small text-ash">{shy.name}</span>
            </span>
          </span>
        </HoloCard>
        <div className="w-60">
          <PersonalityCard personality="grumpy-pirate" index={11} cursed />
        </div>
      </Row>
    </KitSection>
  )
}

function StatesSection() {
  const steps = ['Examining specimen', 'Finding its boundaries', 'Separating the body', 'Reading the label']
  const [step, setStep] = useState(1)
  const [progress, setProgress] = useState(42)
  return (
    <KitSection id="states" title="States" note="Every async feature: initial, loading, processing, success, error, empty, disabled, permission-denied, offline. The controls here drive the components directly; no real work is running.">
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel variant="inset" className="grid place-items-center py-8">
          <RitualLoader label="Preparing the creature engine…" size="sm" />
        </Panel>
        <Panel variant="inset" className="flex flex-col items-center gap-4 py-8">
          <RitualLoader steps={steps} activeStep={step} size="sm" />
          <div className="flex gap-2">
            <StickerButton size="sm" variant="ghost" sound={false} disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
              Back
            </StickerButton>
            <StickerButton size="sm" variant="secondary" sound={false} disabled={step === steps.length - 1} onClick={() => setStep((s) => s + 1)}>
              Next step
            </StickerButton>
          </div>
        </Panel>
        <Panel variant="inset" className="flex flex-col gap-5 py-8">
          <RitualLoader label="Rendering reel" progress={progress / 100} detail={`frame ${Math.round(progress * 5.4)} of 540`} size="sm" layout="inline" />
          <Slider value={[progress]} onValueChange={([v]) => setProgress(v ?? 0)} aria-label="Lab progress value" getAriaValueText={(v: number) => `${v} percent`} />
        </Panel>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Meter label="Export" value={progress} valueText={`${progress}% encoded`} />
        <Meter label="Arena votes, Ketch-Up" kind="meter" tone="violet" value={62} marks={[50]} valueText="62 percent of votes" />
      </div>
      <EmptyState
        title="Two objects. One questionable experiment."
        description="Put a creature on each side of the table to begin."
        sigil="stitch"
        actions={<StickerButton variant="secondary">Choose from the Crypt</StickerButton>}
      />
      <ErrorState
        title="Export failed."
        whatFailed="The video encoder stopped at frame 212."
        dataSafe="Your project is still available."
        suggestions={['Try again', 'Lower the resolution to 720p']}
        onRetry={() => toast('Retry pressed (lab demo, nothing re-ran).')}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <PermissionState device="camera" status="denied" fallback={{ label: 'Upload an image', onClick: () => toast('Upload pressed (lab demo).'), icon: <Upload strokeWidth={1.75} /> }} />
        <PermissionState device="microphone" status="prompt" onRequest={() => toast('Request pressed (lab demo, no permission asked).')} />
      </div>
    </KitSection>
  )
}

function InputsSection() {
  const [name, setName] = useState('')
  const [brief, setBrief] = useState('')
  const [drama, setDrama] = useState([72])
  const [lang, setLang] = useState('en')
  const touched = name.length > 0 && name.trim().length < 2
  return (
    <KitSection id="inputs" title="Inputs" note="Field wires label, hint and error. Radix primitives are already skinned: use them as they are.">
      <div className="grid gap-6 md:grid-cols-2">
        <Field label="Brand name" hint="Shown on reel end cards" error={touched ? 'At least two characters.' : undefined} required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Type one letter to see the error" />
        </Field>
        <Field label="Marketing brief" aside={<span className="font-mono text-micro text-dust">{brief.length}/140</span>}>
          <Textarea value={brief} maxLength={140} onChange={(e) => setBrief(e.target.value)} rows={3} />
        </Field>
        <div className="flex flex-col gap-3">
          <Label id="drama-l">Drama</Label>
          <Slider aria-labelledby="drama-l" value={drama} onValueChange={setDrama} getAriaValueText={(v: number) => `Drama ${v} of 100`} />
          <span className="font-mono text-label text-dust">drama {drama[0]}</span>
        </div>
        <div className="flex flex-col gap-3">
          <Label>Language</Label>
          <ToggleGroup type="single" value={lang} onValueChange={(v) => v && setLang(v)} aria-label="Language">
            <ToggleGroupItem value="en">English</ToggleGroupItem>
            <ToggleGroupItem value="hi">Hindi</ToggleGroupItem>
            <ToggleGroupItem value="hinglish">Hinglish</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-3">
          <Label>Reel format</Label>
          <Select defaultValue="roast">
            <SelectTrigger aria-label="Reel format" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="roast">Roast Battle</SelectItem>
              <SelectItem value="birth">Fusion Birth</SelectItem>
              <SelectItem value="confession">Product Confession</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-3">
          <Label>Hook</Label>
          <RadioGroup defaultValue="joke" aria-label="Hook" className="flex gap-5">
            {['question', 'shock', 'joke'].map((h) => (
              <label key={h} className="flex items-center gap-2 text-small text-bone">
                <RadioGroupItem value={h} />
                {h}
              </label>
            ))}
          </RadioGroup>
        </div>
      </div>
      <Tabs defaultValue="spirit">
        <TabsList aria-label="Studio panels">
          <TabsTrigger value="spirit">Spirit</TabsTrigger>
          <TabsTrigger value="voice">Voice</TabsTrigger>
          <TabsTrigger value="talk">Talk</TabsTrigger>
        </TabsList>
        <TabsContent value="spirit" className="pt-4 text-small text-ash">
          Tray tabs: one panel at a time on mobile.
        </TabsContent>
        <TabsContent value="voice" className="pt-4 text-small text-ash">
          Voice panel content.
        </TabsContent>
        <TabsContent value="talk" className="pt-4 text-small text-ash">
          Talk panel content.
        </TabsContent>
      </Tabs>
      <Tabs defaultValue="all">
        <TabsList variant="line" aria-label="Codex filter">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="fused">Fused</TabsTrigger>
          <TabsTrigger value="cursed">Cursed</TabsTrigger>
        </TabsList>
      </Tabs>
    </KitSection>
  )
}

function OverlaysSection() {
  return (
    <KitSection id="overlays" title="Overlays and feedback" note="Dialogs and sheets trap focus. Toasts are transient; toastUndo gives the five-second resurrection window.">
      <Row label="dialog, sheet, tooltip">
        <Dialog>
          <DialogTrigger asChild>
            <StickerButton variant="secondary">Open dialog</StickerButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Exorcise Ketch-Up?</DialogTitle>
              <DialogDescription>It will plead. You will have five seconds to bring it back.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <StickerButton variant="ghost">Keep it</StickerButton>
              </DialogClose>
              <DialogClose asChild>
                <StickerButton variant="danger">Exorcise</StickerButton>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Sheet>
          <SheetTrigger asChild>
            <StickerButton variant="secondary">Open sheet</StickerButton>
          </SheetTrigger>
          <SheetContent side="right">
            <SheetHeader>
              <SheetTitle>Transcript</SheetTitle>
              <SheetDescription>Side sheet for tablet panels; use side="bottom" on phones.</SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>
        <IconButton label="Open the camera" icon={<Camera strokeWidth={1.75} />} variant="secondary" />
        <WithTooltip label="WithTooltip wraps any focusable element">
          <StickerButton variant="ghost">Hover or focus me</StickerButton>
        </WithTooltip>
      </Row>
      <Row label="toast">
        <StickerButton variant="ghost" size="sm" onClick={() => toast('The creature has notes.')}>
          toast
        </StickerButton>
        <StickerButton variant="ghost" size="sm" onClick={() => toast.success('Saved to the Crypt.')}>
          success
        </StickerButton>
        <StickerButton variant="ghost" size="sm" onClick={() => toast.error('Export failed. Your project is still available.')}>
          error
        </StickerButton>
        <StickerButton variant="ghost" size="sm" onClick={() => toastUndo('Lumen was exorcised.', () => toast.success('Lumen is back.'))}>
          toastUndo
        </StickerButton>
      </Row>
    </KitSection>
  )
}

const GLITCH_WORDS = ['Sleeping', 'Possessed', 'Cursed']

function MotionSection() {
  const [replay, setReplay] = useState(0)
  const [word, setWord] = useState(0)
  return (
    <KitSection id="motion" title="Motion and text" note="Motion explains state or it goes. Under reduced motion these settle on their end frame.">
      <div className="flex flex-col gap-3">
        <KineticTitle as="p" size="title" text="Every product just got a soul" replayKey={replay} className="text-bone" />
        <div>
          <StickerButton variant="ghost" size="sm" onClick={() => setReplay((r) => r + 1)}>
            Replay title
          </StickerButton>
        </div>
      </div>
      <Row label="GlitchText (state swap)">
        <GlitchText text={GLITCH_WORDS[word] ?? ''} className="font-display text-title text-bone" />
        <StickerButton variant="ghost" size="sm" onClick={() => setWord((w) => (w + 1) % GLITCH_WORDS.length)}>
          Swap state
        </StickerButton>
      </Row>
      <Marquee label="The five rituals" duration={30}>
        {['Summon', 'Possess', 'Stitch', 'Unleash', 'Haunt'].map((r) => (
          <span key={r} className="flex items-center gap-3 font-display text-title text-bone/80">
            <Sigil name={r.toLowerCase() as SigilName} size={28} className="text-ecto" />
            {r}
          </span>
        ))}
      </Marquee>
    </KitSection>
  )
}

function IconsSection() {
  return (
    <KitSection id="icons" title="Sigils and glyphs" note="Sigils are the ritual icons (Lucide at strokeWidth 1.75 for the rest). Glyphs mark the twelve personality archetypes.">
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
        {SIGIL_NAMES.map((n) => (
          <li key={n} className="flex flex-col items-center gap-2 rounded-sticker border border-slab bg-crypt py-4 text-bone">
            <Sigil name={n} size={28} />
            <span className="font-mono text-micro text-dust">{n}</span>
          </li>
        ))}
      </ul>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {Object.keys(GLYPHS).map((n) => (
          <li key={n} className="flex flex-col items-center gap-2 rounded-sticker border border-slab bg-crypt py-4 text-bone">
            <ArchetypeGlyph name={n} size={32} />
            <span className="font-mono text-micro text-dust">{n}</span>
          </li>
        ))}
      </ul>
    </KitSection>
  )
}
