/** Small Dexie-backed hooks shared by the owner and shopper views. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BrandProfile, Creature, Product } from '@shared/schemas'
import { db } from '@/services/db'
import { resolvePlacement } from '@/engine/ar/placement'
import type { ArPlacement } from '@/engine/ar/types'
import { SETTINGS, hauntDefaultPlacement } from './lib'
import { readStoredTarget, type StoredTarget } from './target'

/** The product's brand profile on THIS device (brand rules only apply where the brand was set up). */
export function useBrand(brandId: string | undefined): BrandProfile | null {
  const [brand, setBrand] = useState<BrandProfile | null>(null)
  useEffect(() => {
    let live = true
    if (!brandId) return setBrand(null)
    db.brands
      .get(brandId)
      .then((b) => live && setBrand(b ?? null))
      .catch(() => live && setBrand(null))
    return () => {
      live = false
    }
  }, [brandId])
  return brand
}

/** undefined = still checking, null = none on this device */
export function useStoredTarget(product: Product) {
  const [target, setTarget] = useState<StoredTarget | null | undefined>(undefined)
  const refresh = useCallback(() => {
    readStoredTarget(product)
      .then(setTarget)
      .catch(() => setTarget(null))
  }, [product])
  useEffect(refresh, [refresh])
  return { target, setTarget, refresh }
}

/** Creature placement on the packaging: owner-tuned value from db.settings, else a label-friendly default. */
export function usePlacement(creature: Creature, product: Product, targetAspect?: number) {
  const creatureAspect = product.cutoutSize.w / product.cutoutSize.h
  const fallback = useMemo(
    () => hauntDefaultPlacement(creatureAspect, targetAspect ?? creatureAspect),
    [creatureAspect, targetAspect],
  )
  const [saved, setSaved] = useState<ArPlacement | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const key = SETTINGS.placement(creature.id)

  useEffect(() => {
    let live = true
    db.settings
      .get(key)
      .then((r) => live && setSaved(r?.value ? resolvePlacement(r.value as Partial<ArPlacement>) : null))
      .catch(() => {})
    return () => {
      live = false
      window.clearTimeout(timer.current)
    }
  }, [key])

  const persist = (value: ArPlacement | null) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const write: Promise<unknown> = value ? db.settings.put({ key, value }) : db.settings.delete(key)
      write.catch(() => {})
    }, 250)
  }

  const placement = saved ?? fallback
  const update = (p: Partial<ArPlacement>) => {
    const next = resolvePlacement({ ...placement, ...p })
    setSaved(next)
    persist(next)
  }
  const reset = () => {
    setSaved(null)
    persist(null)
  }
  return { placement, creatureAspect, isCustom: saved !== null, update, reset }
}
