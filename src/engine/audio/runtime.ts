/**
 * App-wide audio singletons. Importing this module is cheap: no AudioContext is created until a user
 * gesture calls `audio.unlock()` (see <SoundUnlock/> in react.tsx).
 */
import { useSession } from '@/state/session'
import { createAmbience } from './ambience'
import { browserEnv, createAudioEngine, type AudioSession } from './engine'
import { createMusicPlayer } from './music'
import { createSfxPlayer, playMeterThreshold as playMeter } from './sfx'

/** Mute lives in the session store (CLAUDE.md §5.6); the engine subscribes so mute is instant. */
const sessionAdapter: AudioSession = {
  getMuted: () => useSession.getState().muted,
  subscribeMuted: (cb) =>
    useSession.subscribe((state, prev) => {
      if (state.muted !== prev.muted) cb(state.muted)
    }),
}

export const audio = createAudioEngine(sessionAdapter, browserEnv())
export const sfx = createSfxPlayer(audio)
export const ambience = createAmbience(audio)
export const music = createMusicPlayer(audio)

/** `playMeterThreshold(50 | 80 | 100)` for the Possession Meter. */
export const playMeterThreshold = (threshold: number) => playMeter(sfx, threshold)
