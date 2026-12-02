/**
 * Haunted Label Kit (feature 92) on the owner view: print a possessed label that the tracker can lock onto.
 * The engine (`bakeHauntedLabel`) draws the label on a canvas, encodes a 300 dpi PNG and compiles the SAME pixels
 * into a MindAR .mind, graded by the real quality heuristic. Everything runs on this device.
 * Hero demo props also ship a pre-baked kit (public/assets/labels); a kit baked here replaces it for this device and
 * is what Hold It Up tracks on the webcam.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Layers, Printer } from 'lucide-react'
import type { Creature, Product } from '@shared/schemas'
import { Chip } from '@/components/ui/Chip'
import { ErrorState } from '@/components/ui/ErrorState'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { LABEL_SIZES, LABEL_SIZE_IDS, labelFileName, type LabelSizeId, type TextureDensity } from '@/engine/ar/labelKit'
import type { BakedLabel, LabelBakeProgress } from '@/engine/ar/renderLabel'
import { useSfx } from '@/engine/audio'
import { useImageUrl } from '@/services/images'
import { cn } from '@/lib/utils'
import { readLabelKits, saveLabelKit, type LabelKit } from './target'

const H2 = 'font-sans text-heading font-semibold text-bone'
const BAKE_STEPS = ['Drawing the label', 'Encoding the print file', 'Teaching the tracker', 'Packing the target']
const bakeStep = (p: LabelBakeProgress | null) =>
  !p ? 0 : p.stage === 'rendering' ? 0 : p.stage === 'encoding' ? 1 : p.stage === 'finalising' || p.stage === 'done' ? 3 : 2
const LEVEL_TONE = { good: 'ecto', fair: 'candy', poor: 'blood' } as const

type Bake =
  | { kind: 'idle' }
  | { kind: 'baking'; progress: LabelBakeProgress | null; density: TextureDensity }
  | { kind: 'done'; baked: BakedLabel; density: TextureDensity; saved: boolean }
  | { kind: 'failed'; message: string; density: TextureDensity }

function saveFile(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  saveFile(url, filename)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Label kits this device has for the creature (baked here, else shipped). undefined = still reading. */
export function useLabelKits(product: Product, creatureId: string) {
  const [kits, setKits] = useState<LabelKit[] | undefined>(undefined)
  const refresh = useCallback(() => {
    readLabelKits(product, creatureId)
      .then(setKits)
      .catch(() => setKits([]))
  }, [product, creatureId])
  // first read waits for an idle moment: the owner view's creature preview and QR get the main thread first
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(refresh, { timeout: 2000 })
      return () => window.cancelIdleCallback(id)
    }
    const t = window.setTimeout(refresh, 400)
    return () => window.clearTimeout(t)
  }, [refresh])
  return { kits, refresh }
}

/**
 * `publicId`: the shelf id of a published creature; the label's QR then opens that (any phone) instead of the local id.
 * `localOnly`: a creature made here that is not published, so a label's QR would open on this device only.
 */
export function LabelKitPanel({
  creature,
  product,
  origin,
  publicId,
  localOnly = false,
}: {
  creature: Creature
  product: Product
  origin: string | null
  publicId?: string
  localOnly?: boolean
}) {
  const [size, setSize] = useState<LabelSizeId>('a6')
  const [bake, setBake] = useState<Bake>({ kind: 'idle' })
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const ctl = useRef<AbortController | null>(null)
  const { kits, refresh } = useLabelKits(product, creature.id)
  const play = useSfx()
  const kit = kits?.find((k) => k.size === size)
  const kitPng = useImageUrl(kit?.png)
  const isDemo = Boolean(product.isDemo || creature.isDemo)

  useEffect(() => () => ctl.current?.abort(), [])
  useEffect(() => {
    if (bake.kind !== 'done') return setPreviewUrl(null)
    const url = URL.createObjectURL(bake.baked.png)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [bake])

  const run = async (density: TextureDensity) => {
    ctl.current?.abort()
    const c = new AbortController()
    ctl.current = c
    setBake({ kind: 'baking', progress: null, density })
    try {
      const { bakeHauntedLabel } = await import('@/engine/ar/renderLabel')
      const baked = await bakeHauntedLabel(
        { creature: publicId ? { ...creature, id: publicId } : creature, product, size, density, ...(origin ? { origin } : {}) },
        { signal: c.signal, onProgress: (p) => setBake((b) => (b.kind === 'baking' ? { ...b, progress: p } : b)) },
      )
      if (c.signal.aborted) return
      let saved = false
      if (baked.target?.ok) {
        try {
          await saveLabelKit(product, size, { png: baked.png, mind: baked.target.compiled, qrUrl: baked.label.qr.url })
          saved = true
          refresh()
        } catch {
          toast.error('The label could not be saved on this device. Download it instead.')
        }
      }
      setBake({ kind: 'done', baked, density, saved })
      play(baked.target?.ok ? 'successChime' : 'uiError')
    } catch (e) {
      if (c.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return setBake({ kind: 'idle' })
      play('uiError')
      setBake({ kind: 'failed', message: e instanceof Error ? e.message : 'The label could not be drawn.', density })
    }
  }

  const pngName = labelFileName(creature.name, size, 'png')
  const mindName = labelFileName(creature.name, size, 'mind')
  const sizeSwitch = (
    <ToggleGroup
      type="single"
      value={size}
      onValueChange={(v) => {
        if (!v || bake.kind === 'baking') return
        setSize(v as LabelSizeId)
        setBake({ kind: 'idle' })
      }}
      aria-label="Label size"
      disabled={bake.kind === 'baking'}
    >
      {LABEL_SIZE_IDS.map((id) => (
        <ToggleGroupItem key={id} value={id} className="coarse:h-11">
          {LABEL_SIZES[id].name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )

  return (
    <Panel className="space-y-4" aria-labelledby="haunt-label-title" data-label-kit={bake.kind}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="haunt-label-title" className={H2}>
          Print a haunted label
        </h2>
        {isDemo && <span className="shrink-0 pt-1 font-mono text-micro uppercase tracking-label text-dust">Demo prop</span>}
      </div>
      <p className="text-small text-ash">
        A specimen label built from {creature.name}, its verified facts and the seal, with a stitched texture band the tracker can lock onto. Stick it on any jar, or
        show it on a phone to your webcam.
      </p>
      {sizeSwitch}

      {bake.kind === 'baking' ? (
        <div className="space-y-3">
          <RitualLoader
            size="sm"
            layout="inline"
            steps={BAKE_STEPS}
            activeStep={bakeStep(bake.progress)}
            progress={bake.progress ? bake.progress.percent / 100 : undefined}
            label="Possessing the label"
            detail={bake.progress ? `${bake.progress.message}. ${Math.round(bake.progress.percent)}%, on this device.` : 'On this device. Nothing is uploaded.'}
          />
          <StickerButton size="sm" variant="ghost" className="coarse:min-h-11" onClick={() => ctl.current?.abort()}>
            Cancel
          </StickerButton>
        </div>
      ) : bake.kind === 'failed' ? (
        <ErrorState title="The label could not be drawn." whatFailed={bake.message} dataSafe onRetry={() => void run(bake.density)} announce={false} />
      ) : bake.kind === 'done' ? (
        <BakedResult
          baked={bake.baked}
          density={bake.density}
          saved={bake.saved}
          previewUrl={previewUrl}
          pngName={pngName}
          mindName={mindName}
          onDense={() => void run('dense')}
          onRetry={() => void run(bake.density)}
        />
      ) : (
        <div className="space-y-3">
          {kit && (
            <div className="flex items-start gap-3">
              <LabelThumb src={kitPng} alt={`${creature.name} label, ${LABEL_SIZES[size].name}`} />
              <div className="min-w-0 space-y-1.5">
                <p className="text-small text-bone">{kit.prebaked ? 'Shipped kit for this demo prop.' : `Baked on this device${kit.bakedAt ? ` on ${kit.bakedAt.slice(0, 10)}` : ''}.`}</p>
                {kit.info && <QualityLine level={kit.info.level} score={kit.info.score} features={kit.info.featureCount} />}
                {kit.qrUrl && <p className="font-mono text-micro break-all text-ash">QR opens {kit.qrUrl}</p>}
                {publicId && kit.qrUrl && !kit.qrUrl.includes(publicId) && (
                  <p className="text-small text-candy">This label was made before {creature.name} went on the shelf, so its QR opens on this device only. Make a fresh label.</p>
                )}
                {kit.prebaked && kit.qrUrl && origin && !kit.qrUrl.startsWith(origin) && (
                  <p className="text-small text-candy">This QR points at another address. Make a fresh label for {origin}.</p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <KitDownload ref_={kit.png} filename={pngName} label="PNG" />
                  <KitDownload ref_={kit.mind} filename={mindName} label=".mind" />
                </div>
              </div>
            </div>
          )}
          <StickerButton variant="secondary" icon={<Printer strokeWidth={1.75} />} onClick={() => void run('standard')} disabled={!origin} disabledReason="Reading the public address">
            {kit ? 'Make a fresh label' : 'Make the label'}
          </StickerButton>
          {localOnly && <p className="text-small text-candy">Publish {creature.name} to the shelf first, or this label's QR will open on this device only.</p>}
          <p className="font-mono text-micro uppercase tracking-label text-dust">
            {LABEL_SIZES[size].widthPx} x {LABEL_SIZES[size].heightPx} px at 300 dpi. Print at 100% (actual size).
          </p>
        </div>
      )}
    </Panel>
  )
}

function LabelThumb({ src, alt }: { src: string | null; alt: string }) {
  return (
    <div className="aspect-[105/148] w-24 shrink-0 overflow-hidden rounded-stamp border-2 border-ink bg-bone shadow-hard-sm">
      {src ? <img src={src} alt={alt} className="block size-full object-contain" /> : <span className="sr-only">Loading the label preview</span>}
    </div>
  )
}

function QualityLine({ level, score, features }: { level: 'good' | 'fair' | 'poor'; score: number; features: number }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Chip size="sm" variant="solid" tone={LEVEL_TONE[level]}>
        Tracking: {level}
      </Chip>
      <span className="font-mono text-micro uppercase tracking-label text-ash">
        {Math.round(score * 100)}/100 · {features} features
      </span>
    </span>
  )
}

function KitDownload({ ref_, filename, label }: { ref_: LabelKit['png']; filename: string; label: string }) {
  const url = useImageUrl(ref_)
  return (
    <StickerButton
      size="sm"
      variant="ghost"
      className="coarse:min-h-11"
      icon={<Download strokeWidth={1.75} />}
      disabled={!url}
      disabledReason="Reading the file"
      onClick={() => url && saveFile(url, filename)}
      aria-label={`Download ${filename}`}
    >
      {label}
    </StickerButton>
  )
}

function BakedResult(o: {
  baked: BakedLabel
  density: TextureDensity
  saved: boolean
  previewUrl: string | null
  pngName: string
  mindName: string
  onDense: () => void
  onRetry: () => void
}) {
  const { baked } = o
  const t = baked.target
  const advice = t?.ok ? t.advice : null
  const downloadPng = () => {
    saveBlob(baked.png, o.pngName)
    toast.success('Label saved', { description: `${o.pngName}. Print at 100% (actual size).` })
  }
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <LabelThumb src={o.previewUrl} alt={`The label just made, ${baked.label.layout.size.name}`} />
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            <StickerButton size="sm" variant="secondary" className="coarse:min-h-11" icon={<Download strokeWidth={1.75} />} onClick={downloadPng}>
              Download PNG
            </StickerButton>
            {t?.ok && (
              <StickerButton size="sm" variant="ghost" className="coarse:min-h-11" icon={<Download strokeWidth={1.75} />} onClick={() => saveBlob(t.compiled.blob, o.mindName)}>
                .mind
              </StickerButton>
            )}
          </div>
          <p className="font-mono text-micro break-all text-ash">QR opens {baked.label.qr.url}</p>
          {o.saved && <p className="text-small text-bone">Saved on this device. Hold It Up can track it on the webcam now.</p>}
        </div>
      </div>

      {advice && t?.ok && (
        <Panel variant="specimen" padding="sm" className="space-y-1.5" role="status">
          <p className="font-mono text-label uppercase tracking-label text-void">
            {t.compiled.featureCount} features · {Math.round(t.compiled.quality.score * 100)}/100 · {advice.level}
            {o.density === 'dense' ? ' · dense texture' : ''}
          </p>
          <p className="text-small text-void">{advice.message}</p>
          {advice.suggestDensity && (
            <StickerButton size="sm" variant="ghost" icon={<Layers strokeWidth={1.75} />} onClick={o.onDense} className="coarse:min-h-11 [--sb-edge:var(--color-ink)] [--sb-text:var(--color-void)]">
              Try the dense texture
            </StickerButton>
          )}
        </Panel>
      )}

      {t && !t.ok && (
        <ErrorState
          title="The tracking target failed."
          whatFailed={t.message}
          dataSafe="The label PNG is still ready to print."
          onRetry={o.onRetry}
          code={t.error.code}
          announce={false}
        />
      )}

      {baked.label.notes.length > 0 && (
        <ul className={cn('space-y-1 text-small text-ash')}>
          {baked.label.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
