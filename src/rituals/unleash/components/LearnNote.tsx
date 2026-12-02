/**
 * Reels That Learn (F53) on the format deck: which format and hook pairing the share counters favour, or an honest
 * "not enough data yet". Counters are impressions (public page opens) and plays (video starts) of shared, non-demo
 * reels. They measure attention; this note never calls them sales.
 */
import { useCallback, useEffect, useState } from 'react'
import type { HookStyle, ReelFormat } from '@shared/schemas'
import { getReelStats, ReelShareError } from '@/services/reels'
import { Meter, StickerButton, toast } from '@/components/ui'
import { cardFor, isOpen } from '../formats'
import { daySeed, learnFromStats, type LearnView } from '../learn'
import { HOOK_LABEL } from '../reelOps'

type Load = { kind: 'loading' } | { kind: 'error'; offline: boolean } | { kind: 'ready'; view: LearnView | null }

export function LearnNote({ format, qa, fusion = false, disabled, onTake }: { format: ReelFormat; qa: boolean; fusion?: boolean; disabled?: boolean; onTake: (f: ReelFormat, h: HookStyle) => void }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [nonce, setNonce] = useState(0)
  const retry = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    const ac = new AbortController()
    setLoad({ kind: 'loading' })
    getReelStats({ signal: ac.signal }).then(
      (stats) => !ac.signal.aborted && setLoad({ kind: 'ready', view: learnFromStats(stats, (f) => isOpen(f, { qa, fusion }), daySeed()) }),
      (e) => !ac.signal.aborted && setLoad({ kind: 'error', offline: e instanceof ReelShareError && e.code === 'OFFLINE' }),
    )
    return () => ac.abort()
  }, [qa, fusion, nonce])

  if (load.kind === 'ready' && !load.view) return null
  const v = load.kind === 'ready' ? load.view : null

  return (
    <section aria-labelledby="unleash-learn-h" aria-busy={load.kind === 'loading' || undefined} className="flex flex-col gap-2 rounded-panel border border-slab px-3.5 py-3">
      <h3 id="unleash-learn-h" className="font-mono text-label uppercase tracking-label text-ash">
        Reels that learn
      </h3>
      <div aria-live="polite" className="flex flex-col gap-2">
        {load.kind === 'loading' && <p className="text-small text-dust">Reading the share counters…</p>}
        {load.kind === 'error' && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-small text-ash">{load.offline ? 'Offline. Recommendations need the share counters. Every format still works.' : 'The share counters did not answer. Every format still works.'}</p>
            <StickerButton variant="ghost" size="sm" onClick={retry}>
              Try again
            </StickerButton>
          </div>
        )}
        {v?.kind === 'insufficient' && (
          <>
            <p className="text-small text-bone">
              <span className="font-semibold">Not enough data yet.</span> {v.total} {v.total === 1 ? 'impression' : 'impressions'} from shared reels so far. A format and hook pairing needs {v.min} before it is ranked.
            </p>
            <Meter label="Busiest pairing" value={v.best} max={v.min} valueText={`${v.best} of ${v.min}`} size="sm" />
          </>
        )}
        {v?.kind === 'pick' && (
          <>
            <p className="text-small text-bone">
              <span className="font-semibold">{v.proven ? 'Recommended:' : 'Worth a try:'}</span> {cardFor(v.format).label} with a {HOOK_LABEL[v.hookStyle]} hook.{' '}
              <span className="text-ash">
                {v.proven
                  ? `${v.plays} ${v.plays === 1 ? 'play' : 'plays'} from ${v.impressions} impressions, about ${Math.round(v.rate * 100)} percent played.`
                  : `Only ${v.impressions} ${v.impressions === 1 ? 'impression' : 'impressions'} so far. The ranking keeps testing pairings it has not seen enough of.`}
              </span>
            </p>
            <StickerButton
              variant="ghost"
              size="sm"
              disabled={disabled}
              disabledReason={disabled ? 'Wait for the current step to finish.' : undefined}
              className="self-start"
              onClick={() => {
                onTake(v.format, v.hookStyle)
                toast.success(`${cardFor(v.format).label} with a ${HOOK_LABEL[v.hookStyle]} hook it is.`)
              }}
            >
              {v.format === format ? `Use the ${HOOK_LABEL[v.hookStyle]} hook` : `Use ${cardFor(v.format).label}`}
            </StickerButton>
          </>
        )}
      </div>
      <p className="font-mono text-micro uppercase tracking-label text-dust">Impressions are page opens. Plays are video starts. Neither is a sale.</p>
    </section>
  )
}
