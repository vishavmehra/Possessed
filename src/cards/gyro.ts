/**
 * Device-tilt access for holographic cards.
 *
 * iOS 13+ gates `deviceorientation` behind `DeviceOrientationEvent.requestPermission()`, which only resolves a prompt
 * when called synchronously inside a user gesture. Android and desktop browsers need no prompt. This module is the one
 * place that knows the difference: `tapCard()` (called from a card's click) asks once, `useGyro()` says what a card may do.
 *
 *   status  'granted'      events flow (no permission API, or the user said yes)
 *           'prompt'       iOS, not asked yet: the next tap on a card asks
 *           'denied'       the user (or iOS Settings) said no: touch/pointer tilt keeps working, the gyro stays off
 *           'unsupported'  no DeviceOrientationEvent at all
 *
 * Only ONE card follows the phone at a time (the one last tapped): twelve cards each writing styles every sensor
 * frame is wasted work on a phone, and "tilt the card in your hand" is the whole idea.
 */
import { useSyncExternalStore } from 'react'

export type GyroStatus = 'granted' | 'prompt' | 'denied' | 'unsupported'

interface RequestablePermission {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

export interface GyroSnapshot {
  status: GyroStatus
  /** the card that follows the device right now (last tapped), or null */
  active: string | null
}

const listeners = new Set<() => void>()
let snap: GyroSnapshot = { status: detect(), active: null }
let asking: Promise<GyroStatus> | null = null

function detect(): GyroStatus {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return 'unsupported'
  const needs = typeof (window.DeviceOrientationEvent as unknown as RequestablePermission).requestPermission === 'function'
  return needs ? 'prompt' : 'granted'
}

function set(next: Partial<GyroSnapshot>) {
  const merged = { ...snap, ...next }
  if (merged.status === snap.status && merged.active === snap.active) return
  snap = merged
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const getGyro = (): GyroSnapshot => snap

/** React binding: re-renders when the permission status or the active card changes. */
export function useGyro(): GyroSnapshot {
  return useSyncExternalStore(subscribe, getGyro, getGyro)
}

/**
 * Call from a click/tap handler (the gesture iOS requires). Marks `cardId` as the card that follows the phone and,
 * on iOS, asks for motion access the first time. Resolves with the final status; never rejects.
 * `onDenied` runs once per page load when the answer is no, so the caller can tell the person why tilt stays touch-only.
 */
export function tapCard(cardId: string, onDenied?: () => void): Promise<GyroStatus> {
  set({ active: cardId })
  if (snap.status !== 'prompt') return Promise.resolve(snap.status)
  if (asking) return asking
  const api = (window.DeviceOrientationEvent as unknown as RequestablePermission).requestPermission
  // the call itself stays synchronous with the tap; only its answer is awaited
  asking = (api?.call(window.DeviceOrientationEvent) ?? Promise.resolve('denied' as const))
    .then((answer): GyroStatus => (answer === 'granted' ? 'granted' : 'denied'))
    .catch((): GyroStatus => 'denied')
    .then((status) => {
      asking = null
      set({ status })
      if (status === 'denied') onDenied?.()
      return status
    })
  return asking
}

/** A card that unmounts (or loses the baton) lets go so nothing keeps listening for it. */
export function releaseCard(cardId: string) {
  if (snap.active === cardId) set({ active: null })
}

/** Test seam: reset module state. */
export function __resetGyroForTests(status: GyroStatus = detect()) {
  asking = null
  snap = { status, active: null }
  listeners.forEach((l) => l())
}
