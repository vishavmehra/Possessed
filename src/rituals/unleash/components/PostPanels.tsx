/**
 * After the file exists: the brand review (F55) and the public link (F31). Both act on ONE exported reel through
 * `ReelPost` (reelPost.ts), so the action bar, the Export tab and a saved reel never disagree about its state.
 */
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Check, Copy, ExternalLink, Send, Share2, Trash2, X } from 'lucide-react'
import { REEL_MAX_BYTES, type ReelShareInput } from '@shared/schemas'
import { generateQr } from '@/engine/ar/qr'
import { ReelShareError, shareUrl, unshareReel, uploadReel, type UploadProgress } from '@/services/reels'
import { useAuth } from '@/state/auth'
import { Chip, Field, IconButton, Input, Meter, StickerButton, Textarea, toast } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { ReelPost } from '../reelPost'
import { cleared, lastReason, REASON_MAX, REVIEW_LABEL, type ReviewStatus } from '../review'
import { useOnline } from './ScriptPanel'

export const REVIEW_TONE: Record<ReviewStatus, 'neutral' | 'violet' | 'ecto' | 'blood' | 'candy'> = {
  draft: 'neutral',
  pending_review: 'violet',
  approved: 'ecto',
  rejected: 'blood',
  revision_requested: 'candy',
}

const STEPS: {
  label: string
  done: (s: ReviewStatus) => boolean
  at: (s: ReviewStatus) => boolean
}[] = [
  { label: 'Draft', done: (s) => s !== 'draft', at: (s) => s === 'draft' },
  {
    label: 'In review',
    done: (s) => s !== 'draft' && s !== 'pending_review',
    at: (s) => s === 'pending_review',
  },
  {
    label: 'Decision',
    done: (s) => s === 'approved' || s === 'rejected' || s === 'revision_requested',
    at: () => false,
  },
]

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Why this file cannot leave the device yet, or null. Rejected and sent-back files never clear. */
export function holdReason(post: ReelPost, required: boolean): string | null {
  if (!post.loaded) return 'Checking the brand review…'
  if (cleared(post.review, required)) return null
  switch (post.review?.status) {
    case 'rejected':
      return 'Rejected in brand review. This file stays on this device.'
    case 'revision_requested':
      return 'Changes were requested. Edit the script and export again.'
    case 'pending_review':
      return 'Waiting for brand review. Approve it first.'
    default:
      return 'Brand rules hold this reel until a person approves it. Send it for review.'
  }
}

/* ───────────────────────── review ───────────────────────── */

/** `submitHere`: false where the primary under the stage already says Send for review (one action, one button) */
export function ReviewPanel({ post, headingRef, submitHere = true, className }: { post: ReelPost; headingRef?: RefObject<HTMLHeadingElement | null>; submitHere?: boolean; className?: string }) {
  const r = post.review
  const auth = useAuth((s) => s.status)
  const who = useAuth((s) => s.user?.name)
  const [mode, setMode] = useState<'idle' | 'revise' | 'reject'>('idle')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const hid = useId()
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (mode === 'revise') reasonRef.current?.focus()
  }, [mode])
  if (!r) return null
  const s = r.status
  const last = r.history.at(-1)!
  const why = lastReason(r)

  const run = async (action: Parameters<ReelPost['act']>[0], note?: string) => {
    setBusy(true)
    const err = await post.act(action, note)
    setBusy(false)
    setError(err)
    if (!err) {
      setMode('idle')
      setReason('')
      if (action === 'approve') toast.success('Approved. The reel can be downloaded and shared.')
    }
  }

  return (
    <section
      aria-labelledby={hid}
      className={cn(
        'flex flex-col gap-3 border-l-2 pl-3',
        s === 'approved' ? 'border-ecto' : s === 'rejected' ? 'border-blood' : s === 'revision_requested' ? 'border-candy' : 'border-violet',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 id={hid} ref={headingRef} tabIndex={-1} className="font-mono text-label uppercase tracking-label text-ash outline-none">
          Brand review
        </h4>
        <Chip size="sm" tone={REVIEW_TONE[s]} variant={s === 'approved' ? 'solid' : 'soft'}>
          {REVIEW_LABEL[s]}
        </Chip>
      </div>
      <ol aria-label="Review steps" className="flex flex-wrap gap-x-3 font-mono text-micro uppercase tracking-label">
        {STEPS.map((st) => (
          <li key={st.label} aria-current={st.at(s) ? 'step' : undefined} className={cn('whitespace-nowrap', st.done(s) ? 'text-ecto' : st.at(s) ? 'text-bone' : 'text-dust')}>
            {st.done(s) ? '✓ ' : ''}
            {st.label}
          </li>
        ))}
      </ol>

      <div aria-live="polite" className="flex flex-col gap-3">
        {s === 'draft' && (
          <>
            <p className="text-small text-ash">
              Brand rules hold this reel until a person approves it. Nothing leaves this device before then.
              {submitHere ? '' : ' Send it for review with the button under the stage.'}
            </p>
            {submitHere && (
              <StickerButton variant="secondary" size="md" icon={<Send strokeWidth={1.75} />} loading={busy} loadingLabel="Sending…" onClick={() => void run('submit')} className="self-start">
                Send for review
              </StickerButton>
            )}
          </>
        )}

        {s === 'pending_review' && mode === 'idle' && (
          <>
            <p className="text-small text-ash">Watch the file, then decide. A rejected file can never be shared.</p>
            <div className="flex flex-wrap gap-2">
              <StickerButton variant="secondary" size="md" icon={<Check strokeWidth={2} />} loading={busy} loadingLabel="Approving…" onClick={() => void run('approve')}>
                Approve
              </StickerButton>
              <StickerButton variant="ghost" size="md" onClick={() => setMode('revise')} disabled={busy}>
                Request changes
              </StickerButton>
              <StickerButton variant="ghost" size="md" onClick={() => setMode('reject')} disabled={busy}>
                Reject
              </StickerButton>
            </div>
          </>
        )}

        {s === 'pending_review' && mode === 'revise' && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              void run('request_revision', reason)
            }}
          >
            <Field label="What should change?" required hint="The reason stays with this file." error={error ?? undefined} aside={`${reason.length}/${REASON_MAX}`}>
              <Textarea ref={reasonRef} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={REASON_MAX} rows={3} placeholder="Say “fresh” instead of “new” in scene 2." />
            </Field>
            <div className="flex flex-wrap gap-2">
              <StickerButton type="submit" variant="secondary" size="md" loading={busy} loadingLabel="Sending back…" disabled={!reason.trim()} disabledReason="Write the reason first.">
                Send back with reason
              </StickerButton>
              <StickerButton type="button" variant="ghost" size="md" onClick={() => (setMode('idle'), setError(null))}>
                Cancel
              </StickerButton>
            </div>
          </form>
        )}

        {s === 'pending_review' && mode === 'reject' && (
          <div role="alertdialog" aria-label="Reject this reel" className="flex flex-col gap-3 rounded-panel border border-blood/40 p-3">
            <p className="text-small text-bone">Reject this file for good? It will never be downloaded or shared from here. A new take starts a new review.</p>
            <div className="flex flex-wrap gap-2">
              <StickerButton variant="danger" size="md" icon={<X strokeWidth={2} />} loading={busy} loadingLabel="Rejecting…" onClick={() => void run('reject')}>
                Reject the file
              </StickerButton>
              <StickerButton variant="ghost" size="md" onClick={() => setMode('idle')} autoFocus>
                Keep reviewing
              </StickerButton>
            </div>
          </div>
        )}

        {s === 'approved' && (
          <p className="text-small text-ash">
            Approved {last.by ? `by ${last.by}` : 'on this device'}, {when(last.at)}. It can be downloaded and shared.
          </p>
        )}
        {s === 'rejected' && (
          <p className="text-small text-ash">
            Rejected {last.by ? `by ${last.by}` : 'on this device'}, {when(last.at)}. This file stays here. Write a new take to try again.
          </p>
        )}
        {s === 'revision_requested' && (
          <>
            <blockquote className="border-l-2 border-candy/60 pl-2.5 text-small italic text-bone">{why}</blockquote>
            <p className="text-small text-ash">Edit the script and export again. The new file starts as a draft.</p>
          </>
        )}
        {error && mode !== 'revise' && (
          <p role="alert" className="text-small text-candy">
            {error}
          </p>
        )}
        {!post.saved && <p className="text-small text-candy">This step could not be saved on this device. It will be lost on reload.</p>}
      </div>
      <p className="font-mono text-micro uppercase tracking-label text-dust">
        {auth === 'signed-in' && who ? `Signed in as ${who}` : auth === 'signed-out' ? 'Sign in to put your name on reviews' : 'Recorded on this device'}
      </p>
    </section>
  )
}

/* ───────────────────────── public link ───────────────────────── */

type ShareState = { kind: 'idle' } | { kind: 'uploading'; progress: UploadProgress | null } | { kind: 'error'; error: ReelShareError }

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

/** what blocks sharing this file, in the order a person can fix it */
export function shareBlock(o: { video: Blob | null; input: ReelShareInput | null; hold: string | null; online: boolean }): string | null {
  if (!o.video) return 'Export the reel first.'
  if (o.hold) return o.hold
  if (!o.video.type.toLowerCase().startsWith('video/mp4')) return 'Only MP4 reels can be shared. Export again as MP4.'
  if (o.video.size > REEL_MAX_BYTES) return `This file is ${mb(o.video.size)}. Sharing allows up to ${mb(REEL_MAX_BYTES)}. Export at 720 x 1280.`
  if (!o.input) return 'This reel is missing the details its public page needs.'
  if (!o.online) return 'You are offline. Sharing needs a connection.'
  return null
}

export function SharePanel({ post, video, input, hold, className }: { post: ReelPost; video: Blob | null; input: ReelShareInput | null; hold: string | null; className?: string }) {
  const [state, setState] = useState<ShareState>({ kind: 'idle' })
  const [unsharing, setUnsharing] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const online = useOnline()
  const hid = useId()
  useEffect(() => () => abort.current?.abort(), [])

  const block = shareBlock({ video, input, hold, online })

  const share = async () => {
    if (block || !video || !input) return
    const ac = new AbortController()
    abort.current = ac
    setState({ kind: 'uploading', progress: null })
    try {
      const result = await uploadReel(video, input, {
        signal: ac.signal,
        onProgress: (progress) => setState({ kind: 'uploading', progress }),
      })
      post.setShare(result)
      setState({ kind: 'idle' })
      toast.success('Shared. The link is live.')
    } catch (e) {
      const error = e instanceof ReelShareError ? e : new ReelShareError('SERVER', 'Sharing failed. Try again.')
      setState(error.code === 'ABORTED' ? { kind: 'idle' } : { kind: 'error', error })
    }
  }

  const unshare = async () => {
    const s = post.share
    if (!s) return
    setUnsharing(true)
    try {
      await unshareReel(s.reel.id, s.deleteToken)
      post.setShare(null)
      toast.success('Unshared. The link no longer plays.')
    } catch (e) {
      // already gone counts as unshared
      if (e instanceof ReelShareError && e.code === 'NOT_FOUND') post.setShare(null)
      else toast.error(e instanceof ReelShareError ? e.message : 'Unshare failed. Try again.')
    } finally {
      setUnsharing(false)
    }
  }

  return (
    <section aria-labelledby={hid} className={cn('flex flex-col gap-3', className)}>
      <h4 id={hid} className="font-mono text-label uppercase tracking-label text-ash">
        Public link
      </h4>
      {post.share ? (
        <SharedLink path={post.share.path} unsharing={unsharing} onUnshare={() => void unshare()} />
      ) : state.kind === 'uploading' ? (
        <div className="flex items-end gap-3">
          <Meter
            className="min-w-0 flex-1"
            label="Uploading reel"
            value={state.progress?.fraction ?? 0}
            valueText={state.progress ? `${Math.round(state.progress.fraction * 100)}% of ${mb(state.progress.total)}` : 'Starting the upload'}
          />
          <IconButton label="Cancel upload" icon={<X strokeWidth={1.75} />} variant="ghost" onClick={() => abort.current?.abort()} />
        </div>
      ) : (
        <>
          <p className="text-small text-ash">Uploads the video, creature name, personality, caption and format. Anyone with the link can watch.</p>
          {state.kind === 'error' && (
            <p role="alert" className="text-small text-candy">
              {state.error.message}
              {state.error.retryAfterSec ? ` Try again in about ${Math.ceil(state.error.retryAfterSec / 60)} min.` : ''} The file is safe on this device.
            </p>
          )}
          <StickerButton variant="secondary" size="md" icon={<Share2 strokeWidth={1.75} />} disabled={!!block} disabledReason={block ?? undefined} onClick={() => void share()} className="self-start">
            {state.kind === 'error' ? 'Try sharing again' : 'Share publicly'}
          </StickerButton>
          {/* a brand hold is explained by the review panel above; say the other reasons here */}
          {block && video && !hold && <p className="text-small text-dust">{block}</p>}
        </>
      )}
    </section>
  )
}

function SharedLink({ path, unsharing, onUnshare }: { path: string; unsharing: boolean; onUnshare: () => void }) {
  const url = shareUrl(path)
  const [qr, setQr] = useState<string | null>(null)
  const [qrFailed, setQrFailed] = useState(false)
  useEffect(() => {
    let alive = true
    generateQr(url, { pngWidth: 320 }).then(
      (r) => alive && setQr(r.pngDataUrl),
      () => alive && setQrFailed(true),
    )
    return () => {
      alive = false
    }
  }, [url])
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
      <div className="flex items-center gap-3">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-stamp border-2 border-bone/70 bg-bone">
          {qr ? (
            <img src={qr} alt="QR code that opens the public reel" className="size-full" />
          ) : (
            <span className="px-2 text-center font-mono text-micro uppercase tracking-label text-void/70">{qrFailed ? 'No QR. Use the link.' : 'Drawing QR…'}</span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p role="status" className="text-small text-bone">
            Live. Anyone with this link can watch it.
          </p>
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 self-start text-small text-bone underline decoration-violet underline-offset-4">
            Open the public page
            <ExternalLink aria-hidden className="size-4" strokeWidth={1.75} />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Input readOnly value={url} aria-label="Public reel link" className="min-w-0 flex-1 font-mono text-small" onFocus={(e) => e.currentTarget.select()} />
        <IconButton label="Copy link" icon={<Copy strokeWidth={1.75} />} variant="secondary" onClick={() => void copy()} />
      </div>
      <StickerButton variant="danger" size="sm" icon={<Trash2 strokeWidth={1.75} />} loading={unsharing} loadingLabel="Unsharing…" onClick={onUnshare} className="self-start">
        Unshare
      </StickerButton>
    </div>
  )
}
