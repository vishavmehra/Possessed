import { useRef } from 'react'
import { Download, ImagePlus, Sparkles, X } from 'lucide-react'
import { Chip } from '@/components/ui/Chip'
import { StickerButton } from '@/components/ui/StickerButton'
import { Mono, Section } from './labUi'
import type { LabTarget } from './useLabTarget'

const LEVEL_TONE = { good: 'ecto', fair: 'candy', poor: 'blood' } as const

const kb = (n: number) => `${(n / 1024).toFixed(n > 10240 ? 0 : 1)} KB`

export function TargetPanel({ t }: { t: LabTarget }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const q = t.result?.quality
  return (
    <Section title="1 · Tracking target" kicker="Summon photo → .mind">
      <p className="text-bone/70">
        Pick a photo of the real label (a printed label with detailed artwork tracks best). It is compiled in your browser; nothing is uploaded.
      </p>

      <div className="flex flex-wrap gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Upload a product photo"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) t.loadFile(f)
            e.target.value = ''
          }}
        />
        <StickerButton variant="secondary" size="sm" icon={<ImagePlus />} onClick={() => fileRef.current?.click()} disabled={t.busy}>
          Upload photo
        </StickerButton>
        <StickerButton variant="ghost" size="sm" icon={<Sparkles />} onClick={() => void t.loadDemo()} disabled={t.busy}>
          Use demo (sauce-boss cutout)
        </StickerButton>
      </div>

      {t.source && (
        <div className="flex items-start gap-3">
          <img src={t.source.url} alt="Selected tracking photo" className="h-28 w-28 rounded-control border border-slab bg-void object-contain" />
          <div className="min-w-0 space-y-1">
            <p className="truncate font-semibold text-bone">{t.source.name}</p>
            <Chip size="sm" tone={t.source.kind === 'cutout' ? 'candy' : 'neutral'}>
              {t.source.kind === 'cutout' ? 'cutout only (weak target)' : 'photo'}
            </Chip>
            <div>
              <StickerButton size="sm" loading={t.busy} loadingLabel="Compiling…" onClick={() => void t.compile()}>
                Compile target
              </StickerButton>
            </div>
          </div>
        </div>
      )}

      {t.busy && t.progress && (
        <div className="space-y-1" aria-live="polite">
          <div className="flex items-center justify-between">
            <Mono>{t.progress.message}</Mono>
            <Mono>{Math.round(t.progress.percent)}%</Mono>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(t.progress.percent)}
            aria-label="Compiling tracking target"
            className="h-3 overflow-hidden rounded-pill border border-slab bg-void"
          >
            <div className="h-full bg-violet transition-[width] duration-200" style={{ width: `${t.progress.percent}%` }} />
          </div>
          <StickerButton variant="ghost" size="sm" icon={<X />} onClick={t.cancel}>
            Cancel
          </StickerButton>
        </div>
      )}

      {t.error && (
        <p role="alert" className="rounded-control border border-blood/60 bg-blood/10 p-3 text-blood">
          {t.error}
        </p>
      )}

      {t.result && q && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={LEVEL_TONE[q.level]} variant="solid">
              Target quality: {q.level}
            </Chip>
            <Mono>
              score {Math.round(q.score * 100)} · {t.result.featureCount} feature points · {t.result.width}×{t.result.height}px · {kb(t.result.byteLength)} ·{' '}
              {(t.result.compileMs / 1000).toFixed(1)}s
            </Mono>
          </div>
          <p className="text-micro text-ash">Quality is a heuristic hint from the photo and the compiler's feature count, not a guarantee of tracking on a given phone.</p>
          {q.warnings.length > 0 && (
            <ul className="space-y-1.5">
              {q.warnings.map((w) => (
                <li key={w.code} className="rounded-control border border-candy/40 bg-candy/10 p-2">
                  <span className="font-semibold text-candy">{w.message}</span> <span className="text-bone/75">{w.tip}</span>
                </li>
              ))}
            </ul>
          )}
          <Mono className="block">
            stored in IndexedDB as {t.ref?.kind === 'blob' ? t.ref.blobId : '—'}
            {t.reloadedBytes !== null && (t.reloadedBytes === t.result.byteLength ? ` · reloaded ${kb(t.reloadedBytes)} OK` : ' · RELOAD SIZE MISMATCH')}
          </Mono>
          {t.mindUrl && (
            <a
              href={t.mindUrl}
              download="target.mind"
              className="inline-flex min-h-11 items-center gap-2 font-mono text-label text-ecto underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ecto"
            >
              <Download className="size-4" aria-hidden /> download target.mind
            </a>
          )}
        </div>
      )}
    </Section>
  )
}
