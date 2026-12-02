import { useCallback, useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { IconButton } from '@/components/ui/IconButton'
import { DemoTag } from '@/components/ui/Stamp'
import { StickerButton } from '@/components/ui/StickerButton'
import { useDuck } from '@/engine/audio'
import { cn } from '@/lib/utils'
import { useSession } from '@/state/session'
import { COPY } from '../copy'
import { REELS, REEL_SIZE, clock, megabytes, type EntranceReel } from '../reels'

const C = COPY.reels

/** Vertical drop per slot (md and up): a shelf, not a row. Mobile is a snap-scroll strip. */
const DROPS = ['', 'md:mt-10', 'md:mt-4'] as const
/** Only the paper tag tilts: the video frame stays square to the page so the picture is never resampled. */
const TILTS = ['rotate-[-1deg]', 'rotate-[1.2deg]', 'rotate-[-0.8deg]'] as const

type Phase = 'poster' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'

/**
 * The reel shelf: three real MP4s Unleash exported (reels.ts). Nothing downloads until a visitor presses Play: the
 * posters are lazy images and the <video> element does not exist before the click. Always starts muted; sound is an
 * explicit toggle that yields to the header mute. One reel plays at a time, and a reel that scrolls away pauses.
 * No autoplay of any kind, so there is nothing for reduced motion to switch off beyond the hover lift.
 */
export function ReelShelf() {
  const [active, setActive] = useState<string | null>(null)
  return (
    <div data-reels className="lg:grid lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-x-10 xl:gap-x-14">
      <div className="mb-8 lg:mb-0 lg:pt-2">
        <h3 id="entrance-reels-title" data-silk-anchor className="font-display text-heading leading-tight font-[650] text-bone">
          {C.title}
        </h3>
        <p data-silk-avoid className="mt-3 max-w-[40ch] text-body text-ash">
          {C.lead}
        </p>
        <p data-silk-avoid className="mt-4 max-w-[34ch] font-mono text-label text-ash uppercase tracking-label">
          {C.fact}
        </p>
        <p data-silk-avoid className="mt-4 flex max-w-[34ch] items-start gap-3 text-small text-dust">
          <DemoTag className="shrink-0" label={C.demoLabel} title={C.demoTitle} />
          {C.demoNote}
        </p>
      </div>
      <ul
        aria-labelledby="entrance-reels-title"
        className="relative -mx-(--gutter) flex snap-x snap-mandatory items-start gap-5 overflow-x-auto px-(--gutter) pb-5 [scrollbar-width:thin] md:mx-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible md:px-0 md:pb-0 xl:gap-8"
      >
        {REELS.map((reel, i) => (
          <li key={reel.id} className={cn('w-[min(15.5rem,70vw)] shrink-0 snap-center md:w-auto md:min-w-0', DROPS[i % DROPS.length])}>
            <ReelCard reel={reel} tilt={TILTS[i % TILTS.length] ?? ''} active={active} onActive={setActive} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReelCard({ reel, tilt, active, onActive }: { reel: EntranceReel; tilt: string; active: string | null; onActive: (id: string | null) => void }) {
  const appMuted = useSession((s) => s.muted)
  const videoRef = useRef<HTMLVideoElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLSpanElement>(null)
  const [mounted, setMounted] = useState(false)
  const [phase, setPhase] = useState<Phase>('poster')
  const [sound, setSound] = useState(false)
  const captionId = `reel-${reel.id}-caption`
  const soundOn = sound && !appMuted
  const label = `${reel.title}, ${reel.format}, ${clock(reel.seconds)}`

  // the music in a reel ducks the lab ambience, and only while the reel is audibly playing
  useDuck(phase === 'playing' && soundOn, `reel-${reel.id}`)

  const start = useCallback(() => {
    onActive(reel.id)
    setPhase('loading')
    const v = videoRef.current
    if (v) {
      if (v.ended) v.currentTime = 0
      void v.play().catch(() => setPhase('error'))
    } else setMounted(true)
  }, [onActive, reel.id])

  // the video is created by the first Play press: autoplay starts it, always muted (a toggle below opts in to sound)
  const attach = useCallback((v: HTMLVideoElement | null) => {
    videoRef.current = v
    if (v) v.muted = true
  }, [])

  useEffect(() => {
    const v = videoRef.current
    if (v) v.muted = !soundOn
  }, [soundOn, mounted])

  // another reel took over, or this one scrolled away: pause (never leave a muted loop running off screen)
  useEffect(() => {
    if (active !== reel.id) videoRef.current?.pause()
  }, [active, reel.id])
  useEffect(() => {
    const el = frameRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => e && !e.isIntersecting && videoRef.current?.pause(), { threshold: 0.2 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const toggle = () => {
    const v = videoRef.current
    if (!v || phase === 'loading') return
    if (v.paused) start()
    else v.pause()
  }

  const showVideo = mounted && (phase === 'playing' || phase === 'paused' || phase === 'loading')
  const controls = mounted && phase !== 'ended' && phase !== 'error'

  return (
    <figure className="group m-0 transition-transform duration-300 ease-[var(--ease-out)] motion-off:transition-none md:hover:-translate-y-1 motion-off:md:hover:translate-y-0">
      <div
        ref={frameRef}
        data-silk-avoid
        data-phase={phase}
        className="reel-frame relative aspect-[9/16] w-full overflow-hidden rounded-card border-[3px] border-bone bg-ink shadow-hard-violet"
      >
        <img
          src={reel.poster}
          alt=""
          width={540}
          height={960}
          loading="lazy"
          decoding="async"
          className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-300 motion-off:transition-none', showVideo && phase !== 'loading' ? 'opacity-0' : 'opacity-100')}
        />
        {mounted && (
          <video
            ref={attach}
            src={reel.src}
            width={REEL_SIZE.w}
            height={REEL_SIZE.h}
            muted
            autoPlay
            playsInline
            preload="auto"
            aria-label={label}
            aria-describedby={captionId}
            onPlaying={() => setPhase('playing')}
            onPause={(e) => !e.currentTarget.ended && setPhase((p) => (p === 'loading' || p === 'playing' ? 'paused' : p))}
            onWaiting={() => setPhase((p) => (p === 'playing' ? 'loading' : p))}
            onEnded={() => {
              setPhase('ended')
              if (barRef.current) barRef.current.style.transform = 'scaleX(0)'
            }}
            onError={() => setPhase('error')}
            onTimeUpdate={(e) => {
              const v = e.currentTarget
              if (barRef.current && v.duration) barRef.current.style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`
            }}
            onClick={toggle}
            className={cn('absolute inset-0 h-full w-full cursor-pointer bg-ink object-cover transition-opacity duration-300 motion-off:transition-none', showVideo ? 'opacity-100' : 'opacity-0')}
          />
        )}

        {phase === 'loading' && (
          <p role="status" className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center font-mono text-micro text-bone uppercase tracking-label [text-shadow:1px_1px_0_var(--color-ink)]">
            {C.loading}
          </p>
        )}

        {(phase === 'poster' || phase === 'ended') && (
          <div className="absolute inset-x-3 bottom-3 flex">
            <StickerButton
              variant="special"
              size="md"
              block
              icon={phase === 'ended' ? <RotateCcw aria-hidden className="size-4" strokeWidth={1.75} /> : <Play aria-hidden className="size-4" strokeWidth={1.75} fill="currentColor" />}
              aria-label={`${phase === 'ended' ? C.replay : C.play} ${clock(reel.seconds)}, ${reel.title}, ${reel.format}`}
              onClick={start}
              className="coarse:min-h-11"
            >
              {phase === 'ended' ? C.replay : C.play} {clock(reel.seconds)}
            </StickerButton>
          </div>
        )}

        {phase === 'error' && (
          <div role="alert" className="absolute inset-x-3 bottom-3 rounded-panel border border-candy/60 bg-crypt/95 p-3 text-small text-bone">
            {C.error}{' '}
            <a href={reel.src} className="underline decoration-candy underline-offset-4">
              {C.openFile}
            </a>
          </div>
        )}

        {controls && (
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 bg-linear-to-t from-ink/90 to-transparent px-3 pt-8 pb-3">
            <div className="flex items-center gap-2">
              <IconButton
                size="sm"
                variant="secondary"
                label={phase === 'playing' ? C.pause : C.resume}
                tooltip={false}
                icon={phase === 'playing' ? <Pause aria-hidden strokeWidth={1.75} fill="currentColor" /> : <Play aria-hidden strokeWidth={1.75} fill="currentColor" />}
                onClick={toggle}
                disabled={phase === 'loading'}
                className="coarse:min-h-11 coarse:min-w-11"
              />
              <IconButton
                size="sm"
                variant="ghost"
                label={C.sound}
                tooltip={false}
                pressed={soundOn}
                icon={soundOn ? <Volume2 aria-hidden strokeWidth={1.75} /> : <VolumeX aria-hidden strokeWidth={1.75} />}
                onClick={() => setSound((s) => !s)}
                disabled={appMuted}
                aria-describedby={appMuted ? `${captionId}-muted` : undefined}
                className="coarse:min-h-11 coarse:min-w-11"
              />
              <span aria-hidden className="relative ml-1 block h-1.5 min-w-0 flex-1 overflow-hidden rounded-pill bg-bone/25">
                <span ref={barRef} className="absolute inset-0 origin-left scale-x-0 rounded-pill bg-ecto" />
              </span>
            </div>
            {appMuted && (
              <span id={`${captionId}-muted`} className="font-mono text-micro text-bone/80 uppercase tracking-label">
                {C.headerMuted}
              </span>
            )}
          </div>
        )}

        <span aria-hidden className="pointer-events-none absolute -top-px -right-px">
          <DemoTag className="m-2" label={C.demoLabel} title={C.demoTitle} />
        </span>
      </div>

      <figcaption id={captionId} className="mt-4">
        <span className={cn('paper block w-fit max-w-full rounded-stamp px-3 py-2 shadow-hard-sm', tilt)}>
          <span className="block font-display text-small leading-snug font-[650] text-void">{reel.title}</span>
          <span className="mt-1.5 block font-mono text-micro text-void/70 uppercase tracking-label">{reel.format}</span>
        </span>
        <span className="mt-3 block max-w-[30ch] text-small text-ash italic">“{reel.hook}”</span>
        <span className="mt-2 block font-mono text-micro text-dust uppercase tracking-label">
          {clock(reel.seconds)} · {REEL_SIZE.w} x {REEL_SIZE.h} · MP4 · {megabytes(reel.bytes)}
        </span>
        <span className="sr-only">{reel.scene}</span>
      </figcaption>
    </figure>
  )
}
