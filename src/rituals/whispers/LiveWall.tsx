import { useId } from 'react'
import { motion } from 'motion/react'
import type { Product } from '@shared/schemas'
import { Field, Input, Panel, Sigil, Stamp, StickerButton, StickerLink, Switch } from '@/components/ui'
import { useReducedMotion } from '@/state/session'
import { duration, ease } from '@/styles/motion'
import { cn } from '@/lib/utils'
import { C } from './copy'
import { LangChip, ProductThumb, QuestionText } from './parts'
import type { LiveWall as LiveWallState } from './useLiveWall'
import { liveStatusText, wallRows } from './view'

const SHOWN = 6

/**
 * The Live wall: real shopper questions arriving from the router while it is switched on. It carries the LIVE stamp
 * only while the latest poll succeeded and keeps the hand-written sample outside its own figures (a dashed, dimmed
 * note), so nobody can read sample data as live.
 *
 * Two kinds. 'private' is the brand's own products: it needs the router key and shows the key form when the router
 * asks for one. 'public' is the Demo Crypt: the router lets anyone read those questions, so it never asks for a key
 * and says plainly that the wall is public.
 */
export function LiveWall({
  kind = 'private',
  wall,
  liveTotal,
  demoTotal,
  products,
  disabledReason,
  askHref = null,
}: {
  kind?: 'public' | 'private'
  wall: LiveWallState
  liveTotal: number
  demoTotal: number
  products: Record<string, Product>
  disabledReason: string | null
  /** Haunt route of a creature the visitor can question right now (opens in a new tab); null when the Crypt is empty */
  askHref?: string | null
}) {
  const hid = useId()
  const sid = useId()
  const reduced = useReducedMotion()
  const { status } = wall
  const listening = status.enabled && status.source === 'live'
  const isPublic = kind === 'public'
  const rows = wallRows(wall.rows, SHOWN)
  const line = disabledReason && !status.enabled ? `${disabledReason}.` : isPublic && status.phase === 'blocked' ? C.live.publicBlocked : liveStatusText(status)

  return (
    <section aria-labelledby={hid} className="flex min-w-0 flex-col gap-3">
      <Panel padding="md" accent="ecto" className={cn('flex flex-col gap-4', listening && 'border-ecto/50')}>
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 id={hid} className="font-sans text-heading whitespace-nowrap text-bone">
                {C.live.title}
              </h2>
              {listening && (
                <Stamp tone="ecto" rotate={-6} animate={!reduced}>
                  <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-ecto align-middle motion-safe:animate-pulse motion-off:animate-none" />
                  {C.live.stamp}
                </Stamp>
              )}
              {isPublic && <span className="rounded-stamp border border-ecto/40 px-2 py-1 font-mono text-micro uppercase tracking-label text-ecto">{C.live.publicTag}</span>}
            </div>
            <p className="max-w-[62ch] text-small text-ash">{isPublic ? C.live.subPublic : C.live.sub}</p>
          </div>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-small text-bone">
            <Switch checked={wall.on} onCheckedChange={wall.setOn} disabled={Boolean(disabledReason) && !wall.on} aria-describedby={sid} />
            {C.live.toggle}
          </label>
        </header>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <p className="font-mono text-label uppercase text-bone tabular-nums">{isPublic ? C.live.countsPublic(wall.rows.length, wall.arrivals.length) : C.live.counts(liveTotal, wall.arrivals.length)}</p>
          <p className="rounded-stamp border border-dashed border-rune px-2 py-1 font-mono text-micro uppercase tracking-label text-dust">{isPublic ? C.live.sampleApart(demoTotal) : C.live.demoApart(demoTotal)}</p>
        </div>

        <p id={sid} className={cn('text-small', status.source === 'offline' || status.phase === 'blocked' ? 'text-candy' : 'text-ash')}>
          {line} {status.enabled && status.phase !== 'blocked' && status.source !== 'offline' && <span className="text-dust">{C.live.lag}</span>}
        </p>

        {status.phase === 'blocked' && !isPublic && (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              wall.retryKey()
            }}
          >
            <Field label={C.router.keyLabel} hint={`${C.live.keyScope} ${C.router.keyHint}`} className="min-w-[220px] flex-1">
              <Input type="password" autoComplete="off" spellCheck={false} value={wall.token} onChange={(e) => wall.setToken(e.target.value)} />
            </Field>
            <StickerButton type="submit" variant="secondary" size="sm" disabled={!wall.token.trim()} disabledReason={C.live.keyFirst}>
              {C.live.keySubmit}
            </StickerButton>
          </form>
        )}
        {wall.saveError && <p className="text-small text-candy">{C.live.saveFailed}</p>}
        {wall.truncated && <p className="text-small text-dust">{C.live.truncated}</p>}

        {status.enabled &&
          (rows.length > 0 || (status.phase !== 'blocked' && status.source !== 'offline')) &&
          (rows.length === 0 ? (
            <div className="flex flex-col items-start gap-3 border-l-2 border-rune pl-3">
              <p className="text-small text-ash">{isPublic ? C.live.waitingPublic : C.live.waiting}</p>
              {askHref && (
                <>
                  <StickerLink to={askHref} target="_blank" rel="noopener" variant="special" size="sm" className="coarse:min-h-11" icon={<Sigil name="whispers" size={16} strokeWidth={1.75} />}>
                    {isPublic ? C.live.askPublic : C.live.ask}
                  </StickerLink>
                  <p className="max-w-[62ch] text-small text-dust">{isPublic ? C.live.askHintPublic : C.live.askHint}</p>
                </>
              )}
            </div>
          ) : (
            <ol className="flex list-none flex-col divide-y divide-slab" aria-label={C.live.title}>
              {rows.map((a) => {
                const p = products[a.productId]
                const body = (
                  <>
                    <QuestionText question={a.question} language={a.language} />
                    <p className="flex flex-wrap items-center gap-2 text-small text-ash">
                      <ProductThumb product={p} size={20} />
                      <span className="min-w-0 truncate">{p?.name ?? 'Product not in your Crypt'}</span>
                      {(a.language === 'en' || a.language === 'hi' || a.language === 'hinglish') && <LangChip language={a.language} />}
                      <time dateTime={new Date(a.arrivedAtMs).toISOString()} className="font-mono text-micro uppercase tracking-label text-dust">
                        {new Date(a.arrivedAtMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </time>
                    </p>
                  </>
                )
                return reduced ? (
                  <li key={a.id} className="flex flex-col gap-1.5 py-3 first:pt-0">
                    {body}
                  </li>
                ) : (
                  <motion.li
                    key={a.id}
                    className="flex flex-col gap-1.5 py-3 first:pt-0"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: duration.card, ease: ease.out }}
                  >
                    {body}
                  </motion.li>
                )
              })}
            </ol>
          ))}
      </Panel>
    </section>
  )
}
