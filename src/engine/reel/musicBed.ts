/**
 * Music bed for a reel from the shared audio engine (docs/_handoff/AUDIO.md "Music beds"): original procedural
 * score, rendered offline to the reel's exact length. `mixReelAudio` ducks the bed under dialogue itself, so no
 * `duck` ranges are passed here. Any failure resolves to null and the mixer falls back to the built-in bed in audioPlan.ts.
 */
import type { ReelFormat } from '@shared/schemas'
import type { MusicMood } from '@/engine/audio'
import type { ReelPlan } from './types'

/** AUDIO's suggested pairing; `cursed` whenever the reel has the Midnight look. */
export const MOOD_FOR_FORMAT: Readonly<Record<ReelFormat, MusicMood>> = {
  roast_battle: 'hype',
  fusion_birth: 'dramatic',
  product_confession: 'cozy',
  launch_teaser: 'dramatic',
  customer_qa: 'cozy',
}

export const musicMoodFor = (format: ReelFormat, cursed: boolean): MusicMood => (cursed ? 'cursed' : MOOD_FOR_FORMAT[format])

export interface ReelMusicBed {
  buffer: AudioBuffer
  mood: MusicMood
}

// A 24 s bed takes several seconds to render, so remember the last few: toggling formats/hooks back and forth is free.
const CACHE_MAX = 6
const cache = new Map<string, Promise<ReelMusicBed | null>>()

export const renderReelMusicBed = (plan: ReelPlan): Promise<ReelMusicBed | null> => {
  const mood = musicMoodFor(plan.script.format, plan.cursed)
  const seconds = plan.timeline.totalMs / 1000
  const key = `${mood}|${plan.seed}|${plan.timeline.totalMs}`
  const hit = cache.get(key)
  if (hit) return hit
  const job = (async (): Promise<ReelMusicBed | null> => {
    try {
      const { renderMusicBed } = await import('@/engine/audio')
      return { buffer: await renderMusicBed(mood, seconds, { seed: plan.seed }), mood }
    } catch {
      cache.delete(key) // a failure must not be remembered
      return null
    }
  })()
  cache.set(key, job)
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string)
  return job
}
