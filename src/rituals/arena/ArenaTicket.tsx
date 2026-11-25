import { useEffect, useState } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { generateQr } from '@/engine/ar/qr'
import { Chip } from '@/components/ui/Chip'
import { IconButton } from '@/components/ui/IconButton'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { cn } from '@/lib/utils'
import type { ArenaMode } from './useArenaHost'

/**
 * The admission ticket: room code + QR on aged paper, perforated, with the live head count.
 * The QR is generated in the browser from the vote URL (nothing is sent anywhere) with scan-safe dark-on-light colours.
 * In LOCAL MODE the ticket says so on its face, because that QR only works for tabs of this browser.
 */
export interface ArenaTicketProps {
  code: string
  url: string
  mode: ArenaMode
  audience: number
  /** the link to the room is up; false shows the last known head count as stale */
  connected?: boolean
  /** local mode only: why the arena is local (shown above the voter-tab button) */
  reason?: string | null
  /** local mode only: open the vote page in another tab of this browser */
  onOpenVoterTab?: () => void
  /** a smaller ticket (QR 128 px, code at title size) so it does not outshine the stage on the host screen */
  compact?: boolean
  className?: string
}

export function ArenaTicket({ code, url, mode, audience, connected = true, reason, onOpenVoterTab, compact = false, className }: ArenaTicketProps) {
  const [qr, setQr] = useState<{ src: string; for: string } | { error: true; for: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    generateQr(url, { pngWidth: 480 })
      .then((r) => !cancelled && setQr({ src: r.pngDataUrl, for: url }))
      .catch(() => !cancelled && setQr({ error: true, for: url }))
    return () => {
      cancelled = true
    }
  }, [url])

  const current = qr && qr.for === url ? qr : null
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Could not copy. Select the link and copy it by hand.')
    }
  }

  return (
    <article className={cn('relative', className)} aria-label={`Arena ticket, room ${code.split('').join(' ')}`}>
      <div className="paper relative rounded-stamp border-2 border-ink text-void shadow-hard">
        <span className="tape" data-pos="tr" aria-hidden />
        <header className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="min-w-0">
            <p className="font-mono text-micro font-bold uppercase tracking-label">Haunted Arena</p>
            <p className="font-mono text-micro uppercase tracking-label opacity-80">Admit one phone. One vote per round.</p>
          </div>
          {mode === 'local' ? (
            <Chip tone="candy" variant="solid" size="sm" className="shrink-0">
              Local mode
            </Chip>
          ) : connected ? (
            <Chip tone="ecto" variant="solid" size="sm" className="shrink-0">
              Live
            </Chip>
          ) : (
            <Chip tone="candy" variant="solid" size="sm" className="shrink-0" role="status">
              Reconnecting
            </Chip>
          )}
        </header>

        <div className="grid place-items-center px-5 pb-5 pt-4">
          <div className={cn('grid place-items-center rounded-stamp border-2 border-ink bg-bone p-1 shadow-hard-sm', compact ? 'size-36' : 'size-44')}>
            {current && 'src' in current ? (
              <img src={current.src} alt={`QR code that opens ${url}`} width={160} height={160} className={cn('[image-rendering:pixelated]', compact ? 'size-32' : 'size-40')} draggable={false} />
            ) : current ? (
              <p className="px-3 text-center font-mono text-label">QR unavailable. Type the code instead.</p>
            ) : (
              <p className="font-mono text-label opacity-70" role="status">
                Printing QR…
              </p>
            )}
          </div>
        </div>

        {/* perforation: the dashed tear line with the two bites out of the paper */}
        <div className="relative">
          <span aria-hidden className="absolute -left-[13px] -top-3 size-6 rounded-full border-2 border-ink bg-void [clip-path:inset(0_0_0_50%)]" />
          <span aria-hidden className="absolute -right-[13px] -top-3 size-6 rounded-full border-2 border-ink bg-void [clip-path:inset(0_50%_0_0)]" />
          <div className="mx-5 border-t-2 border-dashed border-ink/55" />
        </div>

        <div className="flex flex-col items-center gap-3 px-5 pb-5 pt-4">
          <p className="font-mono text-micro uppercase tracking-label opacity-80">Room code</p>
          <p className={cn('font-mono font-bold leading-none tracking-[0.14em]', compact ? 'text-title' : 'text-display')} aria-label={code.split('').join(' ')}>
            {code}
          </p>
          <div className="flex w-full items-center gap-2 rounded-stamp border-2 border-ink/60 bg-void/[0.06] py-1 pl-3 pr-1">
            <code className="min-w-0 flex-1 truncate font-mono text-label" title={url}>
              {url.replace(/^https?:\/\//, '')}
            </code>
            <IconButton label="Copy vote link" icon={<Copy />} variant="secondary" size="md" onClick={copy} />
          </div>
          <p className="font-mono text-label uppercase tracking-label" role="status" aria-live="polite">
            {!connected ? `Last count: ${audience} ${audience === 1 ? 'phone' : 'phones'}` : audience === 0 ? 'No phones in the room yet' : `${audience} ${audience === 1 ? 'phone' : 'phones'} in the room`}
          </p>
        </div>
      </div>

      {mode === 'local' && onOpenVoterTab && (
        <div className="mt-4 flex flex-col gap-2">
          <p className="text-small text-ash">
            {reason ?? 'The realtime arena service is offline.'} This QR only works inside this browser. Open a voter tab to play the other side of the table.
          </p>
          <StickerButton variant="secondary" size="md" icon={<ExternalLink />} onClick={onOpenVoterTab}>
            Open a voter tab
          </StickerButton>
        </div>
      )}
    </article>
  )
}
