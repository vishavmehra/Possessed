import { useEffect, useState } from 'react'
import type { Creature, Product } from '@shared/schemas'

/**
 * The static Demo Crypt records, loaded with a dynamic import (no IndexedDB): the Entrance works even when
 * storage is blocked, and the route chunk stays small. One shared promise for every caller.
 */
export interface DemoCrypt {
  creatures: Creature[]
  products: Product[]
  /** creature + product for a demo slug (null when the slug is unknown) */
  pair: (slug: string) => { creature: Creature; product: Product } | null
}

let pending: Promise<DemoCrypt> | null = null

export function loadDemoCrypt(): Promise<DemoCrypt> {
  pending ??= import('@/data/demoCrypt')
    .then(({ DEMO_CREATURES, DEMO_PRODUCTS }) => {
      const byCreature = new Map(DEMO_CREATURES.map((c) => [c.id, c]))
      const byProduct = new Map(DEMO_PRODUCTS.map((p) => [p.id, p]))
      return {
        creatures: DEMO_CREATURES,
        products: DEMO_PRODUCTS,
        pair: (slug: string) => {
          const creature = byCreature.get(`demo_creature_${slug}`)
          const product = byProduct.get(`demo_${slug}`)
          return creature && product ? { creature, product } : null
        },
      }
    })
    .catch((e: unknown) => {
      pending = null // allow a retry (chunk fetch can fail offline before it was cached)
      throw e
    })
  return pending
}

export type DemoState = { status: 'loading' } | { status: 'ready'; crypt: DemoCrypt } | { status: 'error' }

export function useDemoCrypt(): DemoState {
  const [state, setState] = useState<DemoState>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    loadDemoCrypt().then(
      (crypt) => alive && setState({ status: 'ready', crypt }),
      () => alive && setState({ status: 'error' }),
    )
    return () => {
      alive = false
    }
  }, [])
  return state
}
