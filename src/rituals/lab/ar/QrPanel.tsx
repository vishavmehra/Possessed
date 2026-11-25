import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { BRAND, QR_PALETTES, buildHauntUrl, generateQr, type QrPaletteName, type QrResult } from '@/engine/ar'
import { Chip } from '@/components/ui/Chip'
import { Mono, Section } from './labUi'

const PALETTE_NAMES = Object.keys(QR_PALETTES) as QrPaletteName[]
/** a deliberately unscannable pairing, to show the guard (falls back and warns) */
const UNSAFE = 'violet-on-bone (rejected)'

export function QrPanel({ defaultCreatureId }: { defaultCreatureId: string }) {
  const [creatureId, setCreatureId] = useState(defaultCreatureId)
  const [mode, setMode] = useState<'shopper' | 'owner'>('shopper')
  const [palette, setPalette] = useState<QrPaletteName | typeof UNSAFE>('void-on-bone')
  const [qr, setQr] = useState<QrResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const url = useMemo(() => {
    try {
      return buildHauntUrl({ creatureId, mode })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid id')
      return null
    }
  }, [creatureId, mode])

  useEffect(() => {
    if (!url) {
      setQr(null)
      return
    }
    setError(null)
    let live = true
    const colors = palette === UNSAFE ? { dark: BRAND.violet, light: BRAND.bone } : QR_PALETTES[palette]
    generateQr(url, { colors })
      .then((r) => live && setQr(r))
      .catch((e) => live && setError(e instanceof Error ? e.message : 'QR failed'))
    return () => {
      live = false
    }
  }, [url, palette])

  const svgHref = qr ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}` : undefined

  return (
    <Section title="4 · Haunt QR" kicker="Packaging entry point">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="space-y-3">
          <label className="block font-mono text-label text-ash">
            creature id
            <input
              value={creatureId}
              onChange={(e) => setCreatureId(e.target.value.trim())}
              spellCheck={false}
              className="mt-1 block min-h-11 w-full rounded-control border border-slab bg-void px-3 font-mono text-small text-bone focus-visible:outline-2 focus-visible:outline-ecto"
            />
          </label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Link mode">
            {(['shopper', 'owner'] as const).map((m) => (
              <Chip key={m} pressed={mode === m} onClick={() => setMode(m)}>
                mode={m}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="QR colours">
            {[...PALETTE_NAMES, UNSAFE].map((p) => (
              <Chip key={p} pressed={palette === p} onClick={() => setPalette(p as typeof palette)} tone={p === UNSAFE ? 'blood' : 'neutral'}>
                {p}
              </Chip>
            ))}
          </div>
          {error && (
            <p role="alert" className="text-blood">
              {error}
            </p>
          )}
          {url && <Mono className="block break-all">{url}</Mono>}
          {qr && (
            <Mono className="block">
              {qr.moduleCount}×{qr.moduleCount} modules · quiet zone {qr.quietZoneModules} · ECC {qr.ecc} · contrast {qr.contrast.toFixed(1)}:1
              {qr.warnings.length > 0 && <span className="text-candy"> · fell back to Void-on-Bone ({qr.warnings.join(', ')})</span>}
            </Mono>
          )}
          <p className="text-micro text-ash">
            The id is the local database id: a shopper's phone can only open it once the creature is published through the Worker (opaque, revocable token, docs/16 §16).
          </p>
        </div>
        <div className="grid place-items-center">
          {qr ? (
            <div className="w-44 rounded-control border-[3px] border-bone bg-bone p-0 shadow-[4px_4px_0_0_var(--color-violet)]">
              <img src={qr.pngDataUrl} alt={`QR code for ${url}`} className="block h-auto w-full" />
            </div>
          ) : (
            <div className="grid h-44 w-44 place-items-center rounded-control border border-dashed border-slab text-ash">no QR</div>
          )}
        </div>
      </div>
      {qr && (
        <div className="flex flex-wrap gap-4">
          <a
            href={qr.pngDataUrl}
            download={`haunt-${creatureId}.png`}
            className="inline-flex min-h-11 items-center gap-2 font-mono text-label text-ecto underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ecto"
          >
            <Download className="size-4" aria-hidden /> PNG (print)
          </a>
          <a
            href={svgHref}
            download={`haunt-${creatureId}.svg`}
            className="inline-flex min-h-11 items-center gap-2 font-mono text-label text-ecto underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ecto"
          >
            <Download className="size-4" aria-hidden /> SVG
          </a>
        </div>
      )}
    </Section>
  )
}
