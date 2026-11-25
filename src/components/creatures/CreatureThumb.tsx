/**
 * CreatureThumb — a living thumbnail for grids (Crypt, Codex, Stitch slots, Séance seats).
 * No WebGL context per thumbnail: every thumb is a 2D canvas fed by the ONE shared offscreen renderer
 * (src/engine/creature/thumbHub.ts). Visible thumbs breathe, blink and follow the cursor at ~24 fps.
 */
import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import type { Creature, Product } from '@shared/schemas'
import { registerThumb, type ThumbHandle } from '@/engine/creature/thumbHub'
import { useImageUrl } from '@/services/images'
import { useMidnight, useReducedMotion } from '@/state/session'
import { hasWebGL, useCreatureImage } from './useCreatureImage'

export interface CreatureThumbProps {
  creature: Creature
  product: Product
  sleeping?: boolean
  /** eyes follow the pointer (default true) */
  gaze?: boolean
  /** redraw rate while visible (default 24) */
  fps?: number
  className?: string
  /** poke the thumbnail (e.g. on hover/tap in a grid) — increments re-trigger */
  pokeKey?: number
}

export function CreatureThumb({ creature, product, sleeping, gaze = true, fps, className, pokeKey }: CreatureThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const handle = useRef<ThumbHandle | null>(null)
  const img = useCreatureImage(product.cutout)
  const url = useImageUrl(product.cutout)
  const reduced = useReducedMotion()
  const midnight = useMidnight()
  const [webgl] = useState(() => hasWebGL())
  const label = `${creature.name}, a possessed ${product.name}${sleeping ? ' (asleep)' : ''}`

  // (re)register when the pixels or the creature definition change
  const defKey = `${creature.id}|${creature.updatedAt}|${product.id}|${JSON.stringify(product.faceAnchor)}`
  useEffect(() => {
    const canvas = canvasRef.current
    if (!webgl || img.status !== 'ready' || !canvas) return
    let h: ThumbHandle | null = null
    try {
      h = registerThumb({ canvas, product, creature, image: img.image, sleeping, gaze, reducedMotion: reduced, midnight, fps })
    } catch {
      h = null
    }
    handle.current = h
    return () => {
      h?.unregister()
      handle.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webgl, img.status, img.image, defKey])

  useEffect(() => {
    handle.current?.update({ sleeping, reducedMotion: reduced, midnight, gaze, fps })
  }, [sleeping, reduced, midnight, gaze, fps])

  useEffect(() => {
    if (pokeKey) handle.current?.poke()
  }, [pokeKey])

  if (!webgl || img.status === 'error') {
    return url ? <img src={url} alt={label} draggable={false} className={clsx('block h-full w-full object-contain', className)} /> : null
  }
  return <canvas ref={canvasRef} role="img" aria-label={label} className={clsx('block h-full w-full', className)} />
}
