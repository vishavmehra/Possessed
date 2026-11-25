/**
 * Every FX component exposes plain numeric properties through `ref`, backed directly by shader uniforms,
 * so GSAP timelines can drive them without React re-renders:
 *   const circle = useRef<FxHandle>(null)
 *   tl.to(circle.current, { progress: 1, duration: 2.4 })
 * Props of the same name also work; a prop only writes when its value changes, so it never fights a timeline.
 */
import { useLayoutEffect } from 'react'
import type { IUniform } from 'three'

export interface FxHandle {
  /** 0..1 — the effect's whole sequence (ignite, burst, strike, sew…) */
  progress: number
  /** brightness / density multiplier, 1 = designed look */
  intensity: number
}

export function uniformHandle<K extends string>(map: Record<K, IUniform<number>>): Record<K, number> {
  const handle = {} as Record<K, number>
  for (const key of Object.keys(map) as K[]) {
    Object.defineProperty(handle, key, {
      enumerable: true,
      get: () => map[key].value,
      set: (v: number) => {
        map[key].value = v
      },
    })
  }
  return handle
}

/** Copy an optional numeric prop into a uniform whenever the prop changes. */
export function useUniformProp(uniform: IUniform<number>, value: number | undefined) {
  useLayoutEffect(() => {
    if (value !== undefined) uniform.value = value
  }, [uniform, value])
}

/** Frozen clock value used under reduced motion: ambient motion stops, progress-driven state still reads. */
export const CALM_TIME = 7.31
