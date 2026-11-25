/**
 * <HoloFoilMaterial> — R3F wrapper around createHoloFoilMaterial. Use as a mesh child:
 *   <mesh><planeGeometry args={[1.6, 2.24]} /><HoloFoilMaterial map={art} pattern="glitter" ref={foil} /></mesh>
 * Tilt the mesh (pointer / GSAP) and the foil shifts by itself. `progress` sweeps a glint across.
 * Reduced motion: the slow drift stops — a static foil treatment (docs/10 §12.2); view-angle response stays.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Texture } from 'three'
import { useReducedMotion } from '@/state/session'
import { createHoloFoilMaterial, type HoloPattern } from '@/engine/shaders/holoFoil'
import { CALM_TIME, uniformHandle, useUniformProp, type FxHandle } from './handle'

export interface HoloFoilMaterialProps {
  map?: Texture | null
  pattern?: HoloPattern
  cursed?: boolean
  /** 0..1 glint sweep across the card */
  progress?: number
  intensity?: number
  seed?: number
  /** respect the map's alpha */
  transparent?: boolean
  ref?: Ref<FxHandle>
}

export function HoloFoilMaterial({
  map = null,
  pattern = 'prism',
  cursed = false,
  progress,
  intensity,
  seed = 0,
  transparent = false,
  ref,
}: HoloFoilMaterialProps) {
  const calm = useReducedMotion()
  const hasMap = map !== null
  // defines are compile-time: a new material only when the variant changes
  const material = useMemo(
    () => createHoloFoilMaterial({ map, pattern, cursed, transparent }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `map` is synced below; only its presence is compile-time
    [hasMap, pattern, cursed, transparent],
  )
  useEffect(() => () => material.dispose(), [material])
  const u = material.uniforms

  useUniformProp(u.uProgress, progress)
  useUniformProp(u.uIntensity, intensity)
  useLayoutEffect(() => {
    u.uMap.value = map
    u.uSeed.value = seed
  }, [u, map, seed])
  useImperativeHandle(ref, () => uniformHandle({ progress: u.uProgress, intensity: u.uIntensity }), [u])

  useFrame(({ clock }) => {
    u.uTime.value = calm ? CALM_TIME : clock.elapsedTime
  })

  return <primitive object={material} attach="material" />
}
