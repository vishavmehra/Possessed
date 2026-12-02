import { useState } from 'react'
import { CloudDownload } from 'lucide-react'
import { scrubForStorage } from '@shared/whispers'
import { ErrorState, Field, Input, RitualLoader, StickerButton, toast } from '@/components/ui'
import { useSfx } from '@/engine/audio'
import { db } from '@/services/db'
import { spirit, useSpiritStatus } from '@/services/spirit'
import { C } from './copy'

type S =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'done'; added: number; truncated: boolean; checked: number }
  | { kind: 'offline' }
  | { kind: 'protected' }
  | { kind: 'error' }

/**
 * Optional: pull shopper whispers that phones logged to the Spirit Router into this browser's Dexie store.
 * Anonymised again on the way in. Unreachable router = a labelled note, local rows untouched, never "0 shoppers".
 * No AI call and no provider key: it reads stored questions only.
 * `productIds` are the visitor's OWN products (the page never passes a Demo Crypt product): those need the router key,
 * and the key form below appears only when the router asks for it. The demo products are public and have their own
 * key-free wall (LiveWall kind 'public'), so nothing here ever asks for a key on their account.
 */
/** router cap per product and request (worker clamps GET /whispers to 50) */
const LIMIT = 50

export function RouterSync({
  disabledReason,
  productIds,
  announce,
  token,
  onToken,
}: {
  disabledReason: string | null
  productIds: string[]
  announce: (m: string) => void
  /** one session-only key shared with the Live wall */
  token: string
  onToken: (t: string) => void
}) {
  const [s, setS] = useState<S>({ kind: 'idle' })
  const status = useSpiritStatus()
  const play = useSfx()

  const pull = async () => {
    setS({ kind: 'busy' })
    try {
      const known = new Set((await db.whispers.toCollection().primaryKeys()) as string[])
      let added = 0
      let checked = 0
      let truncated = false
      for (const pid of productIds) {
        const r = await spirit.listWhispers(pid, { token: token.trim() || undefined, limit: LIMIT })
        if (r.mode === 'offline') {
          const protectedRead = r.fallbackReason === 'http_401' || r.fallbackReason === 'http_403'
          setS({ kind: protectedRead ? 'protected' : 'offline' })
          announce(protectedRead ? C.router.protectedTitle : C.router.unreachable)
          play('uiError')
          return
        }
        checked++
        truncated ||= r.data.truncated
        const rows = r.data.whispers.map((w) => ({ ...w, question: scrubForStorage(w.question).text })).filter((w) => w.question.trim().length > 0)
        added += rows.filter((w) => !known.has(w.id)).length
        if (rows.length > 0) await db.whispers.bulkPut(rows)
      }
      setS({ kind: 'done', added, truncated, checked })
      announce(C.router.done(added))
      toast.success(C.router.done(added))
      play('successChime')
    } catch {
      setS({ kind: 'error' })
      announce(C.router.failTitle)
      play('uiError')
    }
  }

  const blocked = disabledReason !== null
  return (
    <div className="flex flex-col gap-2.5 border-t border-slab pt-5" aria-busy={s.kind === 'busy'}>
      <p className="font-mono text-label uppercase text-dust">{C.router.title}</p>
      <StickerButton
        variant="secondary"
        size="sm"
        icon={<CloudDownload strokeWidth={1.75} />}
        disabled={blocked || productIds.length === 0}
        disabledReason={disabledReason ?? undefined}
        loading={s.kind === 'busy'}
        loadingLabel={C.router.pull}
        onClick={pull}
        className="self-start coarse:min-h-11"
      >
        {C.router.pull}
      </StickerButton>
      {blocked && <p className="text-small text-dust">{disabledReason}.</p>}
      {s.kind === 'busy' && <RitualLoader layout="inline" size="sm" label={C.router.busy} />}
      {s.kind === 'done' && (
        <p className="text-small text-ash">
          {C.router.done(s.added)} {C.router.checked(s.checked)}
          {s.truncated ? ` ${C.router.truncated(LIMIT)}` : ''}
        </p>
      )}
      {(s.kind === 'offline' || (s.kind === 'idle' && status.routerReachable === false)) && <p className="text-small text-candy">{C.router.unreachable}</p>}
      {s.kind === 'protected' && (
        <div className="flex flex-col gap-2.5">
          <p className="text-small text-candy">{C.router.protectedTitle}</p>
          <Field label={C.router.keyLabel} hint={C.router.keyHint}>
            <Input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => onToken(e.target.value)} />
          </Field>
        </div>
      )}
      {s.kind === 'error' && <ErrorState announce={false} title={C.router.failTitle} dataSafe={C.router.failSafe} onRetry={pull} />}
    </div>
  )
}
