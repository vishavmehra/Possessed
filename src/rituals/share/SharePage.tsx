import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Download, Link2, Play, Share2 } from 'lucide-react'
import type { Language, ReelShareMeta } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import { generateQr } from '@/engine/ar/qr'
import { FORMAT_CARDS } from '@/rituals/unleash/formats'
import { getReelMeta, recordReelEvent, reelVideoUrl, ReelShareError, shareUrl } from '@/services/reels'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Panel } from '@/components/ui/Panel'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { Sigil } from '@/components/ui/Sigil'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton, StickerLink } from '@/components/ui/StickerButton'
import { toast } from '@/components/ui/Toaster'

/**
 * Public reel page `/r/:reelId` (F31, docs/06 §7.10). A stranger lands here from a shared link or QR: the reel is the
 * focal point, the creature's identity sits beside it on a specimen label, and one action leads into Possessed.
 * Bare route (no rail/dock). Counts one page view and one play per visit (attention only, see worker/src/reels).
 */

type Load = { id: string } & ({ kind: 'loading' } | { kind: 'ready'; meta: ReelShareMeta } | { kind: 'error'; error: ReelShareError })

const LANG_ATTR: Record<Language, string> = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' }
const HOOK_LABEL = { question: 'Question hook', shock: 'Shock hook', joke: 'Joke hook' } as const

export default function SharePage() {
  const { reelId = '' } = useParams()
  const [load, setLoad] = useState<Load>({ id: reelId, kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const state: Load = load.id === reelId ? load : { id: reelId, kind: 'loading' }

  useEffect(() => {
    const ac = new AbortController()
    getReelMeta(reelId, { signal: ac.signal }).then(
      (meta) => setLoad({ id: reelId, kind: 'ready', meta }),
      (e: unknown) => {
        if (ac.signal.aborted) return
        setLoad({ id: reelId, kind: 'error', error: e instanceof ReelShareError ? e : new ReelShareError('SERVER', 'The spirit realm stumbled. Try again.') })
      },
    )
    return () => ac.abort()
  }, [reelId, attempt])

  const retry = useCallback(() => {
    setLoad({ id: reelId, kind: 'loading' })
    setAttempt((n) => n + 1)
  }, [reelId])

  // offline: try again by itself as soon as the connection returns
  const offline = state.kind === 'error' && state.error.code === 'OFFLINE'
  useEffect(() => {
    if (!offline) return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [offline, retry])

  const viewed = useRef<string | null>(null)
  const readyName = state.kind === 'ready' ? state.meta.creatureName : null
  useEffect(() => {
    if (readyName === null || viewed.current === reelId) return
    viewed.current = reelId
    void recordReelEvent(reelId, 'view')
    document.title = `${readyName} | Possessed`
  }, [readyName, reelId])

  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[1240px] flex-col overflow-x-clip px-(--gutter) pb-10 pt-[calc(0.75rem+env(safe-area-inset-top))]">
      <header className="flex h-14 items-center">
        <Link to="/" className="flex min-h-11 items-center gap-2 font-mono text-label font-bold uppercase tracking-label text-ash hover:text-bone">
          <Sigil name="mark" size={26} strokeWidth={1.6} className="text-ecto" />
          Possessed
        </Link>
      </header>

      {state.kind === 'ready' ? (
        <ReelView meta={state.meta} />
      ) : (
        <div className="grid flex-1 place-items-center py-10">
          <h1 className="sr-only">Shared reel</h1>
          {state.kind === 'loading' ? (
            <RitualLoader size="lg" label="Raising the reel…" />
          ) : state.error.code === 'NOT_FOUND' ? (
            <EmptyState
              size="lg"
              sigil="unleash"
              slotLabel="Reel gone"
              title="This reel has gone quiet."
              description="The link may be mistyped, or its creator unshared it. Nothing of it is kept here."
              actions={
                <StickerLink to="/" icon={<Sigil name="possess" size={18} />}>
                  Possess your own product
                </StickerLink>
              }
            />
          ) : (
            <ErrorState
              className="max-w-xl"
              title={offline ? 'You are offline.' : 'The reel would not rise.'}
              whatFailed={offline ? 'This reel lives online. It will load as soon as your connection returns.' : state.error.message}
              suggestions={state.error.retryAfterSec ? [`Try again in about ${Math.ceil(state.error.retryAfterSec / 60)} min.`] : undefined}
              onRetry={retry}
              retryLabel="Try again"
              secondaryAction={
                <StickerLink to="/" variant="ghost">
                  Open Possessed
                </StickerLink>
              }
            />
          )}
        </div>
      )}
    </div>
  )
}

function ReelView({ meta }: { meta: ReelShareMeta }) {
  const personality = getPersonality(meta.personality)
  const formatLabel = FORMAT_CARDS.find((f) => f.format === meta.format)?.label ?? meta.format.replace(/_/g, ' ')
  const url = shareUrl(`/r/${meta.id}`)
  const [qr, setQr] = useState<string | null>(null)
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  useEffect(() => {
    let alive = true
    generateQr(url, { pngWidth: 360 }).then(
      (r) => alive && setQr(r.pngDataUrl),
      () => undefined, // no QR is fine: the link and Share button still work
    )
    return () => {
      alive = false
    }
  }, [url])

  const share = async () => {
    if (canNativeShare) {
      try {
        await navigator.share({ title: `${meta.creatureName} on Possessed`, text: meta.caption || undefined, url })
        return
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Copy failed. Copy the link from the address bar instead.')
    }
  }

  const shared = new Date(meta.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <article className="grid flex-1 items-center gap-8 py-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,430px)] lg:gap-16">
      <ReelStage meta={meta} formatLabel={formatLabel} />

      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-label uppercase tracking-label text-violet">
            {personality.name} <span aria-hidden>·</span> {formatLabel} <span aria-hidden>·</span> {HOOK_LABEL[meta.hookStyle]}
          </p>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
            <h1 className="min-w-0 break-words font-display text-display leading-none text-balance text-bone">{meta.creatureName}</h1>
            {meta.isDemo && <DemoTag className="mt-2" title="Demo reel: made from sample creatures, not a real product" />}
          </div>
          <p className="text-body text-ash">{personality.tagline}</p>
        </div>

        {meta.caption && (
          <blockquote lang={LANG_ATTR[meta.language]} className="max-w-[44ch] border-l-2 border-ecto pl-4 text-lead text-bone">
            {meta.caption}
          </blockquote>
        )}
        {meta.brandName && (
          <p className="text-small text-ash">
            Made for <span className="font-medium text-bone">{meta.brandName}</span>
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <StickerLink to="/" size="lg" icon={<Sigil name="possess" size={20} />}>
            Possess your own product
          </StickerLink>
          <StickerButton variant="secondary" size="lg" icon={canNativeShare ? <Share2 strokeWidth={1.75} /> : <Link2 strokeWidth={1.75} />} onClick={() => void share()}>
            {canNativeShare ? 'Share this reel' : 'Copy link'}
          </StickerButton>
        </div>

        <Panel variant="specimen" tape="tl" padding="sm" className="flex max-w-sm items-center gap-4">
          {qr ? (
            <img src={qr} alt="QR code that opens this reel" width={112} height={112} className="size-28 shrink-0 rounded-stamp" />
          ) : (
            <span aria-hidden className="grid size-28 shrink-0 place-items-center rounded-stamp border border-dashed border-current/30">
              <Sigil name="unleash" size={28} />
            </span>
          )}
          <dl className="flex min-w-0 flex-col gap-1 font-mono text-micro uppercase tracking-label">
            <dt className="sr-only">Scan</dt>
            <dd className="text-label font-bold">Scan to watch on a phone</dd>
            <dt className="sr-only">Specimen</dt>
            <dd>Specimen {meta.id.slice(0, 6)}</dd>
            <dt className="sr-only">Shared on</dt>
            <dd>Shared {shared}</dd>
          </dl>
        </Panel>

        <p className="max-w-[52ch] text-small text-dust">
          Shared publicly by its creator. Anyone with this link can watch it. Possessed counts page opens and plays for this format, nothing about you.
        </p>
      </div>
    </article>
  )
}

function ReelStage({ meta, formatLabel }: { meta: ReelShareMeta; formatLabel: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)
  const [failed, setFailed] = useState(false)
  const played = useRef(false)
  const src = reelVideoUrl(meta.id)

  const start = () => {
    setStarted(true)
    videoRef.current?.play().catch(() => undefined) // a real failure fires the video's error event
  }

  return (
    <figure className="relative isolate justify-self-center lg:justify-self-end">
      {/* calibrated ritual ring behind the reel: frames the focal point (static under reduced motion) */}
      <svg
        aria-hidden
        viewBox="0 0 200 200"
        className="pointer-events-none absolute top-1/2 left-1/2 -z-1 w-[150%] -translate-x-1/2 -translate-y-1/2 animate-[sigil-spin_140s_linear_infinite] text-violet/30 motion-off:animate-none"
      >
        <circle cx="100" cy="100" r="97" fill="none" stroke="currentColor" strokeWidth="0.5" strokeDasharray="0.8 2.4" />
        <circle cx="100" cy="100" r="90" fill="none" stroke="currentColor" strokeWidth="0.35" />
        {Array.from({ length: 36 }, (_, i) => (
          <line key={i} x1="100" y1="10" x2="100" y2={i % 3 === 0 ? 15 : 12.5} stroke="currentColor" strokeWidth="0.5" transform={`rotate(${i * 10} 100 100)`} />
        ))}
      </svg>
      <span aria-hidden className="absolute top-2 -left-8 hidden rotate-180 whitespace-nowrap font-mono text-micro uppercase tracking-label text-dust [writing-mode:vertical-rl] lg:block">
        Specimen reel · {formatLabel} · 9:16
      </span>

      <div className="relative aspect-[9/16] w-[min(calc(100vw_-_2*var(--gutter)),calc(74dvh*9/16),470px)] overflow-hidden rounded-card border-2 border-ink bg-void shadow-hard-lg">
        <video
          ref={videoRef}
          src={`${src}#t=0.1`}
          controls={started}
          playsInline
          preload="metadata"
          aria-label={`Reel: ${meta.creatureName}, ${formatLabel}`}
          className="size-full bg-void object-contain"
          onPlay={() => {
            setStarted(true)
            if (played.current) return
            played.current = true
            void recordReelEvent(meta.id, 'play')
          }}
          onError={() => setFailed(true)}
        />

        {!started && !failed && (
          <button
            type="button"
            onClick={start}
            className="group absolute inset-0 grid place-items-center bg-void/30 transition-colors duration-200 hover:bg-void/15"
            aria-label={`Play the reel of ${meta.creatureName}`}
          >
            <span className="flex flex-col items-center gap-3">
              <span className="grid size-20 place-items-center rounded-pill border-2 border-ink bg-ecto text-void shadow-hard transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
                <Play className="size-8 translate-x-0.5" fill="currentColor" strokeWidth={1.75} aria-hidden />
              </span>
              <span className="rounded-pill bg-void/70 px-3 py-1 font-mono text-label uppercase tracking-label text-bone">Wake it up</span>
            </span>
          </button>
        )}

        {failed && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-crypt/95 p-6 text-center">
            <Sigil name="unleash" size={36} className="text-candy" />
            <p className="text-body text-bone">This browser could not play the reel.</p>
            <a href={src} download="possessed-reel.mp4" className="inline-flex min-h-11 items-center gap-2 font-mono text-label uppercase tracking-label text-ecto underline underline-offset-4">
              <Download className="size-4" strokeWidth={1.75} aria-hidden />
              Download the MP4
            </a>
          </div>
        )}
      </div>
      <figcaption className="sr-only">
        {meta.creatureName}, a {getPersonality(meta.personality).name} creature, in a {formatLabel} reel.
        {meta.caption ? ` Caption: ${meta.caption}` : ''}
      </figcaption>
    </figure>
  )
}
