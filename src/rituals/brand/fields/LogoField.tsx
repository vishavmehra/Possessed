import { useRef, useState, type DragEvent } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { RitualLoader, StickerButton } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { LogoDraft } from '../brandDraft'
import { LOGO_MESSAGES, checkLogoFile, prepareLogo } from '../logoImage'
import { useLogoUrl } from './useLogoUrl'

/**
 * Logo intake: the "Choose logo" button is the real control (keyboard, touch); the drop zone is a convenience.
 * The image is re-encoded here at <= 512 px and stays on this device. A replaced or removed logo is only deleted
 * from storage when the brand is saved (brandStore.save does it in the same transaction).
 */
interface Props {
  brandName: string
  logo: LogoDraft | null
  onChange: (logo: LogoDraft | null) => void
}

export function LogoField({ brandName, logo, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const url = useLogoUrl(logo)
  const alt = `${brandName.trim() || 'Brand'} logo`

  const take = async (file: File | undefined) => {
    if (!file) return
    const check = checkLogoFile(file)
    if (!check.ok) return setMessage({ tone: 'error', text: check.message })
    setBusy(true)
    setMessage(null)
    try {
      onChange({ blob: await prepareLogo(file) })
      setMessage({ tone: 'ok', text: 'Logo ready. It saves with the brand.' })
    } catch {
      setMessage({ tone: 'error', text: LOGO_MESSAGES.read })
    } finally {
      setBusy(false)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    void take(e.dataTransfer.files?.[0])
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="font-sans text-small font-semibold text-bone">Logo</span>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'flex flex-wrap items-center gap-4 rounded-panel border-2 border-dashed p-4 transition-colors',
          over ? 'border-violet bg-violet/12' : 'border-rune bg-void/50',
        )}
      >
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-sticker border-2 border-rune bg-tomb">
          {busy ? <RitualLoader size="sm" label="Reading the logo…" layout="inline" className="[&_p]:hidden" /> : url ? <img src={url} alt={alt} className="max-h-full max-w-full object-contain" draggable={false} /> : <ImagePlus className="size-7 text-dust" strokeWidth={1.5} aria-hidden />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p id="brand-logo-hint" className="text-small text-ash">{url ? 'Stored on this device only.' : 'Drop a logo or choose a file. PNG, JPEG or WebP, up to 5 MB.'}</p>
          <div className="flex flex-wrap gap-2">
            <StickerButton variant="secondary" size="sm" className="coarse:min-h-11" icon={<ImagePlus strokeWidth={2} />} onClick={() => inputRef.current?.click()} aria-describedby={message?.text ? 'brand-logo-hint brand-logo-note' : 'brand-logo-hint'} loading={busy} loadingLabel="Reading the logo…">
              {url ? 'Replace logo' : 'Choose logo'}
            </StickerButton>
            {logo && (
              <StickerButton variant="ghost" size="sm" className="coarse:min-h-11" icon={<Trash2 strokeWidth={2} />} onClick={() => (setMessage(null), onChange(null))}>
                Remove logo
              </StickerButton>
            )}
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-label="Logo file"
          onChange={(e) => {
            void take(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      <p id="brand-logo-note" role="status" className={cn('min-h-5 text-small', message?.tone === 'error' ? 'text-candy' : 'text-ash')}>
        {message?.text}
      </p>
    </div>
  )
}
