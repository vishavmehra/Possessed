/** Owner-side panels of /haunt/:id: identity, QR seal, tracking target, placement, whisper peek. */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Copy, Download, FileImage, RotateCcw, Wand2 } from 'lucide-react'
import type { Creature, Product, Whisper } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import { summarizeWhispers } from '@shared/whispers'
import { CreatureThumb } from '@/components/creatures/CreatureThumb'
import { Chip } from '@/components/ui/Chip'
import { ErrorState } from '@/components/ui/ErrorState'
import { Field } from '@/components/ui/Field'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { DemoTag, Stamp } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { PLACEMENT_LIMITS } from '@/engine/ar/placement'
import { QR_PALETTES, buildHauntUrl, generateQr, type QrResult } from '@/engine/ar/qr'
import type { CompileProgress } from '@/engine/ar/target'
import type { ArPlacement } from '@/engine/ar/types'
import { useSfx } from '@/engine/audio'
import { db } from '@/services/db'
import { spirit, useSpiritStatus } from '@/services/spirit'
import { useCrypt } from '@/state/crypt'
import { cn } from '@/lib/utils'
import { MAX_LABEL_COVERAGE, SETTINGS, groundedFacts, normalizeOrigin, originScope, placementCoverage } from './lib'
import { prepareTarget, printableTarget, type StoredTarget } from './target'

const H2 = 'font-sans text-heading font-semibold text-bone'

function saveFile(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
}

/* ───────────── identity ───────────── */

export function OwnerIdentity({ creature, product }: { creature: Creature; product: Product }) {
  const p = getPersonality(creature.personalityCardId)
  return (
    <Panel padding="sm" className="flex items-center gap-4">
      {/* tomb well, so the slot is never a void box while the shared thumb renderer warms up */}
      <div className="h-24 w-20 shrink-0 overflow-hidden rounded-sticker bg-tomb">
        <CreatureThumb creature={creature} product={product} />
      </div>
      <div className="min-w-0 space-y-1.5">
        <p className="line-clamp-2 font-display text-heading leading-tight text-bone">{creature.name}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip size="sm" tone="violet">
            {p.name}
          </Chip>
        </div>
        <p className="truncate text-small text-ash">{product.name}</p>
        {(product.isDemo || creature.isDemo) && <p className="text-small text-ash">Demo creature</p>}
        <StickerLink to={`/possess/${creature.id}`} size="sm" variant="ghost" className="-ml-2 coarse:min-h-11">
          Edit its soul
        </StickerLink>
      </div>
    </Panel>
  )
}

/* ───────────── QR seal ───────────── */

/** `publicId`: the shelf id once the creature is published. The seal then carries it instead of the local id, so other phones can open it. */
export function useQrSeal(creature: Creature, publicId?: string) {
  // this page's origin straight away, so the QR is drawn at once; a stored public address replaces it once read
  const [origin, setOrigin] = useState<string>(() => location.origin)
  const [qr, setQr] = useState<QrResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  // the url the seal was last saved for: a new seal (the creature just went on the shelf) is not "sealed" yet
  const [savedUrl, setSavedUrl] = useState<string | null>(null)
  const ownerSet = useRef(false)
  const play = useSfx()

  useEffect(() => {
    let live = true
    db.settings
      .get(SETTINGS.publicOrigin)
      .then((r) => {
        if (live && !ownerSet.current && typeof r?.value === 'string') setOrigin(r.value)
      })
      .catch(() => {}) // storage unreadable: keep location.origin
    return () => {
      live = false
    }
  }, [])

  const url = useMemo(() => {
    try {
      return buildHauntUrl({ origin, creatureId: publicId ?? creature.id, mode: 'shopper' })
    } catch {
      return null
    }
  }, [origin, creature.id, publicId])
  const downloaded = savedUrl !== null && savedUrl === url

  useEffect(() => {
    if (!url) return
    let live = true
    generateQr(url, { colors: QR_PALETTES['void-on-bone'], ecc: 'Q', pngWidth: 1024 })
      .then((r) => live && (setQr(r), setError(null)))
      .catch((e) => live && setError(e instanceof Error ? e.message : 'The QR code could not be made.'))
    return () => {
      live = false
    }
  }, [url])

  const setPublicOrigin = (o: string) => {
    ownerSet.current = true
    setOrigin(o)
    void db.settings.put({ key: SETTINGS.publicOrigin, value: o }).catch(() => {})
  }
  const downloadPng = () => {
    if (!qr) return
    saveFile(qr.pngDataUrl, `haunt-${creature.id}.png`)
    setSavedUrl(url)
    play('successChime')
    toast.success('QR seal saved', { description: `haunt-${creature.id}.png, 1024 px, ready to print.` })
  }
  const downloadSvg = () => {
    if (!qr) return
    saveFile(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}`, `haunt-${creature.id}.svg`)
    setSavedUrl(url)
    toast.success('QR seal saved as SVG')
  }
  const copyLink = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Could not copy. Select the link and copy it yourself.')
    }
  }
  /** downloaded = the seal left this page as PNG or SVG in this session (drives the SEALED stamp) */
  return { origin, url, qr, error, downloaded, publicId, setPublicOrigin, downloadPng, downloadSvg, copyLink }
}

/** `barOwnsDownload`: a sticky action bar already holds the primary Download (phone layout), so the panel's button steps down. */
export function QrSeal({ product, seal, barOwnsDownload = false }: { product: Product; seal: ReturnType<typeof useQrSeal>; barOwnsDownload?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const scope = originScope(seal.origin)

  const apply = (e: FormEvent) => {
    e.preventDefault()
    const r = normalizeOrigin(draft ?? seal.origin)
    if (!r.ok) return setFieldError(r.error) // the last good QR stays
    setFieldError(null)
    setDraft(null)
    seal.setPublicOrigin(r.origin)
  }

  return (
    <Panel variant="sticker" accent="rune" className="space-y-4" aria-labelledby="haunt-seal-title">
      <div className="flex items-start justify-between gap-3">
        <h2 id="haunt-seal-title" className={H2}>
          The seal for the package
        </h2>
        {seal.qr && seal.downloaded && (
          <Stamp tone="ecto" animate rotate={5}>
            Sealed
          </Stamp>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="grid size-40 shrink-0 place-items-center rounded-sticker border-3 border-ink bg-bone shadow-hard">
          {seal.qr ? (
            <img src={seal.qr.pngDataUrl} alt={`QR code that opens ${seal.url}`} className="block size-full rounded-sticker" />
          ) : (
            <span className="font-mono text-micro uppercase text-void/60">{seal.error ?? 'Inking the seal.'}</span>
          )}
        </div>
        {seal.qr && (
          <dl className="grid min-w-0 grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 pt-1 font-mono text-micro uppercase tracking-label">
            <dt className="text-dust">ECC</dt>
            <dd className="text-bone">{seal.qr.ecc}</dd>
            <dt className="text-dust">Quiet</dt>
            <dd className="text-bone">{seal.qr.quietZoneModules} modules</dd>
            <dt className="text-dust">Contrast</dt>
            <dd className="text-bone">{seal.qr.contrast.toFixed(1)}:1</dd>
            <dt className="text-dust">Print</dt>
            <dd className="text-bone">1024 px PNG</dd>
          </dl>
        )}
      </div>
      <p className="rounded-control border border-slab bg-void/60 px-3 py-2 font-mono text-small break-all text-bone">
        <span className="sr-only">Opens </span>
        {seal.url ?? 'Drawing the seal.'}
      </p>

      {product.isDemo ? (
        <p className="text-small text-ash">Demo creature: the link opens on any device, because every browser carries the Demo Crypt.</p>
      ) : seal.publicId ? (
        <p className="rounded-control border border-ecto/40 bg-ecto/10 px-3 py-2 text-small text-bone">
          <span className="font-mono text-micro font-bold tracking-label text-ecto">ON THE SHELF.</span> This seal opens on any phone. Seals printed before publishing still point at this
          device only.
        </p>
      ) : (
        <p className="rounded-control border border-candy/40 bg-candy/10 px-3 py-2 text-small text-bone">
          <span className="font-mono text-micro font-bold tracking-label text-candy">LOCAL ONLY.</span> Opens on this device. Publish it to the shelf below so other phones can open it, then
          print the new seal.
        </p>
      )}

      {scope !== 'public' && (
        <p className="rounded-control border border-candy/40 bg-candy/10 px-3 py-2 text-small text-bone">
          {scope === 'device'
            ? 'This link only opens on this computer. Set the public address before you print.'
            : 'This link only opens on your local network, and phones need https for the camera. Set the public address before you print.'}
        </p>
      )}

      <form onSubmit={apply} className="flex items-end gap-2">
        <Field label="Public address" error={fieldError} className="min-w-0 flex-1">
          <Input
            value={draft ?? seal.origin}
            onChange={(e) => setDraft(e.target.value)}
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            placeholder="https://your-shop.example"
            className="font-mono text-small"
          />
        </Field>
        <StickerButton type="submit" variant="secondary" disabled={draft === null} disabledReason="Type a new address first">
          Set
        </StickerButton>
      </form>

      <div className="flex flex-wrap gap-2">
        <StickerButton
          variant={barOwnsDownload ? 'secondary' : 'primary'}
          icon={<Download strokeWidth={1.75} />}
          onClick={seal.downloadPng}
          disabled={!seal.qr}
          disabledReason="The seal is still being made"
        >
          Download QR (PNG)
        </StickerButton>
        <StickerButton
          variant="ghost"
          size="sm"
          className="coarse:min-h-11"
          icon={<FileImage strokeWidth={1.75} />}
          onClick={seal.downloadSvg}
          disabled={!seal.qr}
          disabledReason="The seal is still being made"
        >
          SVG
        </StickerButton>
        <StickerButton variant="ghost" size="sm" className="coarse:min-h-11" icon={<Copy strokeWidth={1.75} />} onClick={() => void seal.copyLink()} disabled={!seal.url} disabledReason="No link yet">
          Copy link
        </StickerButton>
      </div>
    </Panel>
  )
}

/* ───────────── tracking target ───────────── */

const TARGET_STEPS = ['Reading the label', 'Finding features to lock onto', 'Building the tracking map', 'Packing the target']
const stepOf = (p: CompileProgress | null) => (!p ? 0 : p.stage === 'finalising' || p.stage === 'done' ? 3 : p.stage === 'compiling' ? (p.percent < 55 ? 1 : 2) : 0)
const QUALITY_TONE = { good: 'ecto', fair: 'candy', poor: 'blood' } as const

export function TargetPanel({ product, target, onTarget }: { product: Product; target: StoredTarget | null | undefined; onTarget: (t: StoredTarget) => void }) {
  const [progress, setProgress] = useState<CompileProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ctl = useRef<AbortController | null>(null)
  const upsertProduct = useCrypt((s) => s.upsertProduct)
  const play = useSfx()
  useEffect(() => () => ctl.current?.abort(), [])

  const prepare = async () => {
    ctl.current?.abort()
    const c = new AbortController()
    ctl.current = c
    setBusy(true)
    setError(null)
    setProgress(null)
    try {
      onTarget(await prepareTarget(product, { signal: c.signal, onProgress: setProgress, persistProduct: upsertProduct }))
      play('successChime')
    } catch (e) {
      if (!c.signal.aborted) {
        setError(e instanceof Error ? e.message : 'Compiling failed on this device.')
        play('uiError')
      }
    } finally {
      if (ctl.current === c) setBusy(false)
    }
  }
  const printable = async () => {
    try {
      const url = URL.createObjectURL(await printableTarget(product))
      saveFile(url, `haunt-target-${product.id}.png`)
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch {
      toast.error('The printable target could not be made.')
    }
  }

  const info = target?.info
  return (
    <Panel className="space-y-3" aria-labelledby="haunt-target-title">
      <h2 id="haunt-target-title" className={H2}>
        Tracking target
      </h2>
      {busy ? (
        <div className="space-y-3">
          <RitualLoader
            size="sm"
            layout="inline"
            steps={TARGET_STEPS}
            activeStep={stepOf(progress)}
            progress={progress ? progress.percent / 100 : undefined}
            label="Teaching the tracker this label"
            detail={progress ? `${Math.round(progress.percent)}%, on this device` : 'On this device. The photo never leaves it.'}
          />
          <StickerButton size="sm" variant="ghost" className="coarse:min-h-11" onClick={() => ctl.current?.abort()}>
            Cancel
          </StickerButton>
        </div>
      ) : error ? (
        <ErrorState title="The target could not be prepared." whatFailed={error} dataSafe onRetry={() => void prepare()} announce={false} />
      ) : target === undefined ? (
        <RitualLoader size="sm" layout="inline" label="Checking for a tracking target…" />
      ) : target === null ? (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-body text-bone">Give your packaging a voice.</p>
            <p className="max-w-[62ch] text-small text-ash">Teach the tracker this label once, so the creature can find the real package. It runs on this device.</p>
          </div>
          <StickerButton variant="secondary" size="sm" className="coarse:min-h-11" icon={<Wand2 strokeWidth={1.75} />} onClick={() => void prepare()}>
            Prepare target
          </StickerButton>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {info ? (
              <Chip tone={QUALITY_TONE[info.quality.level]} variant="solid" size="sm">
                Tracking quality: {info.quality.level}
              </Chip>
            ) : (
              <Chip size="sm">Quality not measured on this device</Chip>
            )}
            {info && (
              <span className="font-mono text-micro uppercase tracking-label text-ash">
                {info.featureCount} features · {info.width}×{info.height} · {(info.byteLength / 1024).toFixed(0)} KB · from the {info.sourceKind}
              </span>
            )}
          </div>
          {info && info.quality.warnings.length > 0 && (
            <ul className="space-y-1.5">
              {info.quality.warnings.slice(0, 3).map((w) => (
                <li key={w.code} className="text-small text-bone/85">
                  <span className="text-candy">{w.message}</span> {w.tip}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <StickerButton size="sm" variant="secondary" className="coarse:min-h-11" icon={<Download strokeWidth={1.75} />} onClick={() => void printable()}>
              Download printable target
            </StickerButton>
            <StickerButton size="sm" variant="ghost" className="coarse:min-h-11" icon={<RotateCcw strokeWidth={1.75} />} onClick={() => void prepare()}>
              Rebuild
            </StickerButton>
          </div>
        </div>
      )}
    </Panel>
  )
}

/* ───────────── placement ───────────── */

const SLIDERS: Array<{ key: keyof ArPlacement; label: string; min: number; max: number; step: number; text: (v: number) => string }> = [
  { key: 'scale', label: 'Size', ...PLACEMENT_LIMITS.scale, step: 0.05, text: (v) => `${Math.round(v * 100)} percent of the label width` },
  { key: 'offsetX', label: 'Left / right', ...PLACEMENT_LIMITS.offset, step: 0.05, text: (v) => `${v.toFixed(2)} label widths` },
  { key: 'offsetY', label: 'Down / up', ...PLACEMENT_LIMITS.offset, step: 0.05, text: (v) => `${v.toFixed(2)} label widths` },
  { key: 'lift', label: 'Hover', ...PLACEMENT_LIMITS.lift, step: 0.01, text: (v) => `${v.toFixed(2)} label widths off the surface` },
  { key: 'tiltDeg', label: 'Pop-up tilt', ...PLACEMENT_LIMITS.tiltDeg, step: 1, text: (v) => `${Math.round(v)} degrees` },
]

export function PlacementPanel(o: {
  placement: ArPlacement
  creatureAspect: number
  targetAspect: number
  isCustom: boolean
  update: (p: Partial<ArPlacement>) => void
  reset: () => void
}) {
  const coverage = placementCoverage(o.placement, o.creatureAspect, o.targetAspect)
  const tooMuch = coverage > MAX_LABEL_COVERAGE
  return (
    <Panel className="space-y-4" aria-labelledby="haunt-place-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="haunt-place-title" className={H2}>
          On the package
        </h2>
        <StickerButton size="sm" variant="ghost" className="coarse:min-h-11" icon={<RotateCcw strokeWidth={1.75} />} onClick={o.reset} disabled={!o.isCustom} disabledReason="Already the default">
          Reset
        </StickerButton>
      </div>
      {SLIDERS.map((s) => {
        const v = o.placement[s.key]
        return (
          <div key={s.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span id={`haunt-sl-${s.key}`} className="text-small font-medium text-bone">
                {s.label}
              </span>
              <span className="font-mono text-micro text-ash">{s.key === 'tiltDeg' ? `${Math.round(v)}°` : v.toFixed(2)}</span>
            </div>
            <Slider
              value={[v]}
              min={s.min}
              max={s.max}
              step={s.step}
              onValueChange={([n]) => o.update({ [s.key]: n })}
              aria-labelledby={`haunt-sl-${s.key}`}
              getAriaValueText={(n) => `${s.label} ${s.text(n)}`}
            />
          </div>
        )
      })}
      <p className={cn('text-small', tooMuch ? 'text-candy' : 'text-ash')} role="status">
        Hides about {Math.round(coverage * 100)}% of the label.
        {tooMuch ? ' Shoppers will struggle to read the packaging. Shrink or move the creature.' : ' The label stays readable.'}
      </p>
    </Panel>
  )
}

/* ───────────── whisper peek ───────────── */

export function WhisperPeek({ product }: { product: Product }) {
  const [rows, setRows] = useState<Whisper[] | null>(null)
  const [demo, setDemo] = useState(false)
  const [failed, setFailed] = useState(false)
  const [routerRows, setRouterRows] = useState(false)
  const status = useSpiritStatus()
  const reachable = status.routerReachable === true

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const local = await db.whispers.where('productId').equals(product.id).toArray()
        const byId = new Map(local.map((w) => [w.id, w]))
        // only ask the router when it is known to be up: never a failing request on page load
        if (reachable) {
          const r = await spirit.listWhispers(product.id, { limit: 200 })
          if (r.mode === 'live') {
            r.data.whispers.forEach((w) => byId.set(w.id, w))
            if (live) setRouterRows(r.data.whispers.length > 0)
          }
        }
        let all = [...byId.values()]
        let isDemo = false
        if (all.length === 0 && product.isDemo) {
          const { DEMO_WHISPERS } = await import('@/data/demoWhispers')
          all = DEMO_WHISPERS.filter((w) => w.productId === product.id)
          isDemo = all.length > 0
        }
        if (live) {
          setRows(all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
          setDemo(isDemo)
        }
      } catch {
        if (live) setFailed(true)
      }
    })()
    return () => {
      live = false
    }
  }, [product.id, product.isDemo, reachable])

  const facts = useMemo(() => groundedFacts(product), [product])
  const gap = useMemo(() => (rows && rows.length ? summarizeWhispers(rows, facts).gaps[0]?.headline : undefined), [rows, facts])

  return (
    <Panel variant="specimen" padding="sm" className="space-y-3" aria-labelledby="haunt-whispers-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="haunt-whispers-title" className="font-sans text-heading font-bold text-void">
          Whispers from this package
        </h2>
        {demo && <DemoTag />}
      </div>
      {failed ? (
        <p className="text-small">Could not read the whispers on this device.</p>
      ) : rows === null ? (
        <p className="font-mono text-micro uppercase tracking-label text-void/60">Reading the whispers…</p>
      ) : rows.length === 0 ? (
        <p className="text-small">No questions yet. Scan the QR to be the first.</p>
      ) : (
        <>
          <p className="font-mono text-label uppercase tracking-label text-void/70">
            {rows.length} {rows.length === 1 ? 'question' : 'questions'}
            {demo ? ' · sample data, not real shoppers' : ''}
          </p>
          {gap && <p className="font-sans text-body font-semibold leading-snug text-void">{gap}</p>}
          <ul className="space-y-1.5 border-t border-ink/20 pt-2">
            {rows.slice(0, 3).map((w) => (
              <li key={w.id} className="text-small text-void/85">
                “{w.question}”
              </li>
            ))}
          </ul>
        </>
      )}
      {!demo && !routerRows && rows !== null && !failed && <p className="font-mono text-micro uppercase tracking-label text-void/60">Showing questions from this device only.</p>}
      <StickerLink to={`/whispers?${demo ? '' : 'data=live&'}product=${product.id}`} size="sm" variant="secondary" className="coarse:min-h-11">
        Open the Whispers dashboard
      </StickerLink>
    </Panel>
  )
}
