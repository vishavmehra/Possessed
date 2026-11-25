import { useEffect, useMemo, useState } from 'react'
import { selectCreatedCreatureCount, useCrypt } from '@/state/crypt'
import { useArchive } from './rites/archive'
import { buildRows, countFilters } from './codexModel'

const OPEN_TIMEOUT_MS = 4000

/** Everything the shelf needs: rows (creature + product + archived), counts, Cursed counter, load status. */
export function useCodexData() {
  const ready = useCrypt((s) => s.ready)
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  // Cursed unlock counter: the store's persisted, monotonic "creatures ever created" (never lowered by an exorcism).
  const createdCount = useCrypt(selectCreatedCreatureCount)
  const archive = useArchive((s) => s.map)
  const [now] = useState(() => Date.now())
  const [timedOut, setTimedOut] = useState(false)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => void useArchive.getState().load(), [])

  useEffect(() => {
    if (ready) return
    // The shell loads the Crypt; if it has not after a beat (e.g. the store was re-created), knock once ourselves.
    const knock = setTimeout(() => void useCrypt.getState().load().catch(() => setTimedOut(true)), 1200)
    const t = setTimeout(() => setTimedOut(true), OPEN_TIMEOUT_MS)
    return () => {
      clearTimeout(knock)
      clearTimeout(t)
    }
  }, [ready])

  const own = useMemo(() => creatures.filter((c) => !c.isDemo).length, [creatures])
  const rows = useMemo(() => buildRows(creatures, products, archive), [creatures, products, archive])
  const counts = useMemo(() => countFilters(rows, now), [rows, now])

  const retry = () => {
    setRetrying(true)
    setTimedOut(false)
    useCrypt
      .getState()
      .load()
      .catch(() => setTimedOut(true))
      .finally(() => setRetrying(false))
  }

  const status: 'loading' | 'error' | 'ready' = ready ? 'ready' : timedOut ? 'error' : 'loading'
  return { status, rows, counts, now, ownCount: own, createdCount, retry, retrying }
}
