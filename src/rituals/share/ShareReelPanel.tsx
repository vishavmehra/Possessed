import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, Share2, Trash2, X } from 'lucide-react'
import type { ReelShareInput, ReelShareResult } from '@shared/schemas'
import { ReelShareError, SHARE_PRIVACY_NOTE, shareUrl, unshareReel, uploadReel } from '@/services/reels'
import type { UploadProgress } from '@/services/reels'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Meter } from '@/components/ui/Meter'
import { StickerButton } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'
import { cn } from '@/lib/utils'

/**
 * Share control for Unleash (F31). Nothing leaves the browser until the creator presses "Share publicly"; the
 * privacy note says exactly what becomes public. Shows real upload progress, can cancel, and can unshare.
 *
 *   <ShareReelPanel video={exportResult?.blob ?? null} input={{ creatureName, personality, caption, format, hookStyle, language, isDemo }}
 *     onShared={(r) => db.reels.update(id, { share: r })} initial={record.share} />
 */
export interface ShareReelPanelProps {
  /** the finished MP4 (null until an export exists) */
  video: Blob | null
  /** what the public page shows; null keeps Share disabled */
  input: ReelShareInput | null
  /** why Share is unavailable (shown on the disabled button) */
  disabledReason?: string
  /** an earlier share of this reel (persist the onShared result) so Unshare still works after a reload */
  initial?: ReelShareResult | null
  onShared?: (r: ReelShareResult) => void
  onUnshared?: (reelId: string) => void
  className?: string
}

type State =
  | { kind: 'idle' }
  | { kind: 'uploading'; progress: UploadProgress | null }
  | { kind: 'shared'; result: ReelShareResult; unsharing?: boolean }
  | { kind: 'error'; error: ReelShareError }

export function ShareReelPanel({ video, input, disabledReason, initial, onShared, onUnshared, className }: ShareReelPanelProps) {
  const [state, setState] = useState<State>(initial ? { kind: 'shared', result: initial } : { kind: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const share = async () => {
    if (!video || !input) return
    const ac = new AbortController()
    abort.current = ac
    setState({ kind: 'uploading', progress: null })
    try {
      const result = await uploadReel(video, input, { signal: ac.signal, onProgress: (progress) => setState({ kind: 'uploading', progress }) })
      setState({ kind: 'shared', result })
      onShared?.(result)
    } catch (e) {
      const error = e instanceof ReelShareError ? e : new ReelShareError('SERVER', 'Sharing failed. Try again.')
      setState(error.code === 'ABORTED' ? { kind: 'idle' } : { kind: 'error', error })
    }
  }

  const unshare = async (result: ReelShareResult) => {
    setState({ kind: 'shared', result, unsharing: true })
    try {
      await unshareReel(result.reel.id, result.deleteToken)
      setState({ kind: 'idle' })
      onUnshared?.(result.reel.id)
      toast.success('Reel unshared. The link no longer plays.')
    } catch (e) {
      // already gone counts as unshared
      if (e instanceof ReelShareError && e.code === 'NOT_FOUND') {
        setState({ kind: 'idle' })
        onUnshared?.(result.reel.id)
        return
      }
      setState({ kind: 'shared', result })
      toast.error(e instanceof ReelShareError ? e.message : 'Unshare failed. Try again.')
    }
  }

  const reason = !video ? (disabledReason ?? 'Export the reel first.') : !input ? (disabledReason ?? 'This reel is missing its details.') : undefined

  return (
    <section aria-labelledby="share-reel-heading" className={cn('flex flex-col gap-3', className)}>
      <h3 id="share-reel-heading" className="font-sans text-heading text-bone">
        Public link
      </h3>

      {state.kind === 'shared' ? (
        <SharedLink result={state.result} unsharing={state.unsharing} onUnshare={() => void unshare(state.result)} />
      ) : state.kind === 'uploading' ? (
        <div className="flex items-end gap-3">
          <Meter
            className="flex-1"
            label="Uploading reel"
            value={state.progress?.fraction ?? 0}
            valueText={state.progress ? `${Math.round(state.progress.fraction * 100)}% of ${(state.progress.total / 1024 / 1024).toFixed(1)} MB` : 'Starting upload'}
          />
          <IconButton label="Cancel upload" icon={<X strokeWidth={1.75} />} variant="ghost" onClick={() => abort.current?.abort()} />
        </div>
      ) : (
        <>
          <p className="text-small text-ash">{SHARE_PRIVACY_NOTE}</p>
          {state.kind === 'error' && (
            <p role="alert" className="text-small text-candy">
              {state.error.message}
              {state.error.retryAfterSec ? ` Try again in about ${Math.ceil(state.error.retryAfterSec / 60)} min.` : ''}
            </p>
          )}
          <StickerButton variant="secondary" icon={<Share2 strokeWidth={1.75} />} disabled={!!reason} disabledReason={reason} onClick={() => void share()}>
            {state.kind === 'error' ? 'Try sharing again' : 'Share publicly'}
          </StickerButton>
        </>
      )}
    </section>
  )
}

function SharedLink({ result, unsharing, onUnshare }: { result: ReelShareResult; unsharing?: boolean; onUnshare: () => void }) {
  const url = shareUrl(result.path)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Copy failed. Select the link and copy it.')
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ash" role="status">
        Live. Anyone with this link can watch the reel.
      </p>
      <div className="flex items-center gap-2">
        <Input readOnly value={url} aria-label="Public reel link" className="min-w-0 flex-1 font-mono text-small" onFocus={(e) => e.currentTarget.select()} />
        <IconButton label="Copy link" icon={<Copy strokeWidth={1.75} />} variant="secondary" onClick={() => void copy()} />
        <a href={url} target="_blank" rel="noreferrer" className="grid size-11 shrink-0 place-items-center rounded-control text-ash hover:text-bone" aria-label="Open the public page in a new tab">
          <ExternalLink className="size-5" strokeWidth={1.75} aria-hidden />
        </a>
      </div>
      <StickerButton variant="danger" size="sm" icon={<Trash2 strokeWidth={1.75} />} loading={unsharing} loadingLabel="Unsharing…" onClick={onUnshare} className="self-start">
        Unshare
      </StickerButton>
    </div>
  )
}
