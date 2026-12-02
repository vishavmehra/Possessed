/**
 * Whether the live AR camera preview is mirrored (selfie view), shared with DOM captions that sit outside the AR
 * stage (the Hold It Up card says which way the label moves). Deliberately tiny and dependency-free so a statically
 * imported caption never pulls the AR engine into the main chunk: the stage publishes, captions subscribe.
 * One AR session is live at a time; the stage publishes false when it goes away.
 */
import { useSyncExternalStore } from 'react'

let current = false
const listeners = new Set<() => void>()

export function publishPreviewMirrored(mirrored: boolean): void {
  if (mirrored === current) return
  current = mirrored
  for (const l of [...listeners]) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const usePreviewMirrored = (): boolean => useSyncExternalStore(subscribe, () => current, () => false)
