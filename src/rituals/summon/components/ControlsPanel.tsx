/** Left column: the title, what to do, the privacy promise, the model's honest status, the drop zone, photo facts. */
import { useMemo, useState } from 'react'
import { ImageUp, Lock, Sparkles } from 'lucide-react'
import { StickerButton } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { assessFrame, QUALITY_HINTS } from '@/engine/vision'
import { cn } from '@/lib/utils'
import type { SummonController } from '../state/useSummon'
import { backendText, copy } from '../lib/copy'

export function ControlsPanel({ ctl, onPickFile, className }: { ctl: SummonController; onPickFile: () => void; className?: string }) {
  const { state } = ctl
  const src = state.source
  const showDrop = ['intro', 'camera', 'review', 'select'].includes(state.phase)
  return (
    <div className={cn('flex flex-col gap-6', className)}>
      <header className="flex flex-col gap-4">
        {/* md+ title; mobile shows a compact one above the stage (SummonPage) */}
        <h1 className="font-display text-display text-bone max-md:hidden lg:text-title 2xl:text-display">{copy.title}</h1>
        <p className="max-w-[62ch] text-lead text-ash">{copy.intro}</p>
      </header>

      <ul className="flex flex-col gap-2.5 text-small text-ash">
        <li className="flex items-start gap-2.5">
          <Lock className="mt-0.5 size-4 shrink-0 text-ecto" strokeWidth={1.75} aria-hidden />
          <span>{copy.privacy}</span>
        </li>
        <li className="flex items-start gap-2.5">
          <ImageUp className="mt-0.5 size-4 shrink-0 text-dust" strokeWidth={1.75} aria-hidden />
          <span>{copy.inputs}</span>
        </li>
      </ul>

      <ModelChip ctl={ctl} />

      {showDrop && <Dropzone onPick={onPickFile} onFiles={(f) => void ctl.actions.loadFile(f[0]!, f.length - 1)} />}

      {state.phase === 'intro' && (
        <StickerButton variant="ghost" icon={<Sparkles strokeWidth={1.75} />} className="hidden self-start md:inline-flex" onClick={() => void ctl.actions.loadExample()}>
          {copy.example}
        </StickerButton>
      )}

      {src && <SourceFacts ctl={ctl} />}
    </div>
  )
}

function ModelChip({ ctl }: { ctl: SummonController }) {
  const m = ctl.model
  const r = ctl.state.result
  if (m.status === 'idle') return <Chip tone="neutral" variant="soft" className="self-start">{copy.modelIdle}</Chip>
  if (m.status === 'loading') return <Chip tone="violet" variant="soft" className="self-start">{copy.modelLoading}</Chip>
  const backend = r?.backend ?? m.backend
  const fallback = r ? r.fallbackReason : m.fallbackReason
  if (backend === 'floodfill' || fallback) {
    return (
      <div className="flex flex-col gap-1.5">
        <Chip tone="candy" variant="soft" className="self-start">{copy.modelFallback}</Chip>
        <p className="text-small text-ash">Colour-based selection, rougher edges.{fallback ? ` Reason: ${fallback.replace(/[_-]+/g, ' ')}.` : ''}</p>
      </div>
    )
  }
  return <Chip tone="ecto" variant="soft" className="self-start">{copy.modelReady(backendText(backend))}</Chip>
}

function Dropzone({ onPick, onFiles }: { onPick: () => void; onFiles: (f: File[]) => void }) {
  const [over, setOver] = useState(false)
  return (
    <button
      type="button"
      onClick={onPick}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const files = [...e.dataTransfer.files]
        if (files.length) onFiles(files)
      }}
      className={cn(
        'hidden flex-col items-start gap-1.5 rounded-panel border-2 border-dashed px-5 py-5 text-left transition-colors duration-(--dur-micro) md:flex',
        over ? 'border-violet bg-violet/10' : 'border-rune bg-void/40 hover:border-bone/40',
      )}
    >
      <span className="flex items-center gap-2 text-body font-semibold text-bone">
        <ImageUp className="size-5" strokeWidth={1.75} aria-hidden /> {copy.dropzone}
      </span>
      <span className="text-small text-ash">{copy.dropzoneHint}</span>
    </button>
  )
}

function SourceFacts({ ctl }: { ctl: SummonController }) {
  const src = ctl.state.source!
  const quality = useMemo(() => assessFrame(src.img.pixels), [src])
  // "hold steady / let the camera focus" only makes sense for a camera capture
  const issues = quality.issues.filter((i) => src.kind === 'camera' || i !== 'blurry')
  const kb = src.bytes ? (src.bytes > 1024 * 1024 ? `${(src.bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(src.bytes / 1024)} KB`) : null
  return (
    <section aria-label="Photo details" className="flex flex-col gap-3 border-t border-slab pt-5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono text-micro uppercase tracking-label">
        <dt className="text-dust">File</dt>
        <dd className="truncate normal-case tracking-normal text-bone">{src.name}</dd>
        <dt className="text-dust">Size</dt>
        <dd className="text-bone">
          {src.img.width} x {src.img.height} px{kb ? ` · ${kb}` : ''}
        </dd>
        {src.img.originalWidth !== src.img.width && (
          <>
            <dt className="text-dust">Original</dt>
            <dd className="text-bone">
              {src.img.originalWidth} x {src.img.originalHeight} px
            </dd>
          </>
        )}
      </dl>
      {issues.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {issues.map((i) => (
            <li key={i} className="text-small text-candy">
              <span className="font-mono text-micro uppercase tracking-label">Photo hint:</span> {QUALITY_HINTS[i]}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
