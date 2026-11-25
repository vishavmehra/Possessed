import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ErrorState } from '@/components/ui/ErrorState'
import { RitualLoader } from '@/components/ui/RitualLoader'
import { useCrypt } from '@/state/crypt'
import { COPY } from './copy'
import { resolveTable, type RememberedTable, type ResolvedTable } from './resolveTable'
import { SeanceRoom } from './SeanceRoom'
import { loadRemembered } from './tableMemory'
import type { TableOptions } from './useSeanceTable'

/**
 * /seance: waits for the Crypt and the remembered table, resolves who sits down ONCE, then hands over to the room.
 * "Convene a new séance" remounts the room (key) with the same seats, so the controller is always fresh.
 */
export default function SeancePage() {
  const ready = useCrypt((s) => s.ready)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const [params] = useSearchParams()
  const [remembered, setRemembered] = useState<RememberedTable | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [resolved, setResolved] = useState<ResolvedTable | null>(null)
  const [convene, setConvene] = useState<{ key: number; next?: Pick<TableOptions, 'ids' | 'topic' | 'mode' | 'orderMode'> }>({ key: 0 })

  useEffect(() => {
    let alive = true
    setFailed(false)
    useCrypt
      .getState()
      .load()
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [attempt])

  useEffect(() => {
    let alive = true
    void loadRemembered().then((r) => alive && setRemembered(r))
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (resolved || !ready || remembered === undefined) return
    setResolved(resolveTable({ with: params.get('with'), topic: params.get('topic'), seed: params.get('seed'), turns: params.get('turns') }, { creatures, products }, remembered))
  }, [resolved, ready, remembered, params, creatures, products])

  const options: TableOptions | null = useMemo(() => {
    if (!resolved) return null
    const base: TableOptions = { ids: resolved.ids, topic: resolved.topic, mode: resolved.mode, orderMode: resolved.orderMode, ...(resolved.seed ? { seed: resolved.seed } : {}), ...(resolved.turns ? { turns: resolved.turns } : {}) }
    // a new séance is a fresh conversation: same table and rules, new seed
    return convene.next ? { ...base, ...convene.next, seed: undefined } : base
  }, [resolved, convene.next])

  if (failed) {
    return (
      <div className="px-(--gutter) py-8">
        <ErrorState
          title={COPY.cryptFailed.title}
          whatFailed={COPY.cryptFailed.whatFailed}
          dataSafe
          suggestions={[...COPY.cryptFailed.suggestions]}
          onRetry={() => setAttempt((a) => a + 1)}
          announce={false}
        />
      </div>
    )
  }

  if (!options) return <RitualLoader label={COPY.loadingCrypt} size="lg" fullscreen />

  return (
    <SeanceRoom
      key={convene.key}
      options={options}
      notices={convene.key === 0 && resolved ? resolved.notices : []}
      focusTable={convene.key > 0}
      onConvene={(next) => setConvene((c) => ({ key: c.key + 1, next }))}
    />
  )
}
