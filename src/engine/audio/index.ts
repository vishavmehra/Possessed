/**
 * Possessed sound engine - public API. Everything is procedural (oscillators, noise, filters,
 * envelopes, generated impulse responses): no sample files, no licensing risk.
 *
 *   import { sfx, ambience, audio, useSfx, useAmbience, SoundUnlock } from '@/engine/audio'
 */
export { audio, sfx, ambience, music, playMeterThreshold } from './runtime'
export { useSfx, useAmbience, useDuck, useAudioStatus, useMasterVolume, useMusicBed, SoundUnlock } from './react'
export { SFX_NAMES, SFX_DEFS, METER_THRESHOLD_INTENSITY, MAX_ONESHOT_SECONDS, meterThresholdIntensity } from './sfxRegistry'
export type { SfxName, SfxCategory, SfxDef } from './sfxRegistry'
export { SCENE_NAMES, SCENES } from './scenes'
export type { SceneName, SceneDef } from './scenes'
export type { PlayOptions, SfxHandle, PlayFn } from './sfx'
export type { AudioStatus, AudioEngine, DuckOptions } from './engine'
export type { AmbienceManager } from './ambience'
export { semitoneRatio } from './dsp'
export { MUSIC_MOODS, MOODS as MUSIC_MOOD_INFO, planMusic, renderMusicBed } from './music'
export type { MusicMood, MusicPlan, MusicEvent, MusicHandle, MusicPlayer, PlayMusicOptions, RenderMusicOptions, DuckRange } from './music'
