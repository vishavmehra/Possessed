import { beforeEach, describe, expect, it, vi } from 'vitest'
import { REEL_FORMATS } from '@shared/schemas'
import { MUSIC_MOODS } from '@/engine/audio/musicPlan'
import { makeTestPlan } from './__fixtures__/plan'

const renderMusicBed = vi.fn()
vi.mock('@/engine/audio', () => ({ renderMusicBed: (...a: unknown[]) => renderMusicBed(...a) }))

// imported after the mock is registered; module state (the cache) is reset per test with vi.resetModules()
const load = async () => import('./musicBed')

beforeEach(() => {
  renderMusicBed.mockReset()
  vi.resetModules()
})

describe('musicMoodFor', () => {
  it('maps every reel format to a real audio-engine mood, and cursed overrides all of them', async () => {
    const { musicMoodFor } = await load()
    for (const f of REEL_FORMATS) {
      expect(MUSIC_MOODS).toContain(musicMoodFor(f, false))
      expect(musicMoodFor(f, true)).toBe('cursed')
    }
  })
})

describe('renderReelMusicBed', () => {
  it('renders the exact reel length with the plan seed, and no duck ranges (the mixer ducks)', async () => {
    const { renderReelMusicBed } = await load()
    const fake = { duration: 24.4 } as AudioBuffer
    renderMusicBed.mockResolvedValue(fake)
    const plan = makeTestPlan('roast_battle', 'question')
    const r = await renderReelMusicBed(plan)
    expect(r).toEqual({ buffer: fake, mood: 'hype' })
    expect(renderMusicBed).toHaveBeenCalledTimes(1)
    expect(renderMusicBed).toHaveBeenCalledWith('hype', plan.timeline.totalMs / 1000, { seed: plan.seed })
  })

  it('remembers a finished bed for the same plan', async () => {
    const { renderReelMusicBed } = await load()
    renderMusicBed.mockResolvedValue({ duration: 1 } as AudioBuffer)
    const plan = makeTestPlan('fusion_birth', 'joke')
    await renderReelMusicBed(plan)
    await renderReelMusicBed(plan)
    expect(renderMusicBed).toHaveBeenCalledTimes(1)
  })

  it('resolves null (so the built-in bed is used) when the audio engine fails, and does not cache the failure', async () => {
    const { renderReelMusicBed } = await load()
    renderMusicBed.mockRejectedValueOnce(new Error('no OfflineAudioContext')).mockResolvedValueOnce({ duration: 1 } as AudioBuffer)
    const plan = makeTestPlan('customer_qa', 'question')
    expect(await renderReelMusicBed(plan)).toBeNull()
    expect(await renderReelMusicBed(plan)).not.toBeNull()
    expect(renderMusicBed).toHaveBeenCalledTimes(2)
  })
})
