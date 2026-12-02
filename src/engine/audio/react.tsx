/**
 * React bindings for the sound engine.
 *
 *   <SoundUnlock />                 mount once near the app root: resumes audio on the first interaction
 *   const play = useSfx()           stable play fn; no-ops when muted / before unlock
 *   useAmbience('crypt')            hold an ambience scene while this component is mounted
 *   useDuck(isSpeaking)             lower ambience while a creature talks
 *   const status = useAudioStatus() 'locked' | 'running' | 'muted' | 'suspended' | 'unsupported'
 *   const volume = useMasterVolume() 0..1; set it with audio.setMasterVolume(v)
 */
import { useEffect, useSyncExternalStore } from 'react'
import { DEFAULT_MASTER_VOLUME, type AudioStatus, type DuckOptions } from './engine'
import { ambience, audio, music, sfx } from './runtime'
import type { MusicMood } from './music'
import type { SceneName } from './scenes'
import type { PlayFn } from './sfx'
import { armUnlock } from './unlock'
import { useMidnight } from '@/state/session'

/** The stable sfx.play function. Safe to put in dependency arrays. */
export function useSfx(): PlayFn {
  return sfx.play
}

export function useAudioStatus(): AudioStatus {
  return useSyncExternalStore(audio.subscribe, audio.getStatus, () => 'locked' as AudioStatus)
}

/** Master volume 0..1 (persisted by the engine). Mute is separate and always wins: `useSession().muted`. */
export function useMasterVolume(): number {
  return useSyncExternalStore(audio.subscribeVolume, audio.getMasterVolume, () => DEFAULT_MASTER_VOLUME)
}

/**
 * Hold `scene` while mounted (null/undefined = no request). The most recent mounted request wins.
 * While Midnight Mode is on, the 'midnight' scene is requested instead (CLAUDE.md §4.7);
 * pass `{ midnight: false }` to opt out.
 */
export function useAmbience(scene: SceneName | null | undefined, options: { midnight?: boolean } = {}): void {
  const midnightOn = useMidnight()
  const effective = scene && midnightOn && options.midnight !== false ? 'midnight' : scene
  useEffect(() => {
    if (!effective) return
    return ambience.acquire(effective)
  }, [effective])
}

/**
 * Play an endless music bed while mounted (null/undefined = none). Starts as soon as audio is running (after the first
 * gesture), stops with a fade on unmount, and is silent while muted. Reels use `renderMusicBed` for export instead.
 */
export function useMusicBed(mood: MusicMood | null | undefined, options: { seed?: number; level?: number } = {}): void {
  const status = useAudioStatus()
  const { seed, level } = options
  useEffect(() => {
    if (!mood || status !== 'running') return
    const h = music.play(mood, { seed, level })
    return () => h.stop(600)
  }, [mood, seed, level, status])
}

/** Duck the ambience while `active` is true (e.g. a creature is speaking). Auto-releases after 20 s by default. */
export function useDuck(active: boolean, key = 'speech', options?: DuckOptions): void {
  const depth = options?.depth
  const maxMs = options?.maxMs
  useEffect(() => {
    if (!active) return
    return audio.duck(key, { depth, maxMs })
  }, [active, key, depth, maxMs])
}

/** Renders nothing. Arms first-interaction listeners until the audio context is running. */
export function SoundUnlock(): null {
  const status = useAudioStatus()
  const needsUnlock = status === 'locked' || status === 'muted' ? !audio.unlocked : status === 'suspended' && !audio.hidden
  useEffect(() => {
    if (!needsUnlock) return
    return armUnlock(window, audio)
  }, [needsUnlock])
  return null
}
