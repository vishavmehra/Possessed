import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeHarness } from './testing/harness'
import { createSfxPlayer } from './sfx'
import { SFX_DEFS, SFX_NAMES, type OneShotDef } from './sfxRegistry'
import type { FakeOscillator } from './testing/fakeAudio'

async function setup(opts: Parameters<typeof makeHarness>[0] = {}, maxVoices?: number) {
  const h = makeHarness(opts)
  let clock = 1000
  const player = createSfxPlayer(h.engine, { now: () => clock, maxVoices })
  return { ...h, player, advance: (ms: number) => (clock += ms) }
}

describe('sfx player: no-ops', () => {
  it('does nothing and creates no audio nodes before the context is unlocked', async () => {
    const s = await setup()
    const h = s.player.play('uiPress')
    expect(h.active).toBe(false)
    expect(s.ctx.sources).toHaveLength(0)
    expect(s.ctx.gains).toHaveLength(0)
    expect(() => h.stop()).not.toThrow()
    expect(() => h.setIntensity(0.5)).not.toThrow()
  })

  it('does nothing while muted', async () => {
    const s = await setup()
    await s.engine.unlock()
    s.setMuted(true)
    const before = s.ctx.sources.length
    expect(s.player.play('summonWhoosh').active).toBe(false)
    expect(s.ctx.sources.length).toBe(before)
  })

  it('does nothing while the tab is hidden, and for unknown names', async () => {
    const s = await setup()
    await s.engine.unlock()
    s.setHidden(true)
    expect(s.player.play('uiPress').active).toBe(false)
    s.setHidden(false)
    await Promise.resolve()
    expect(s.player.play('notASound' as never).active).toBe(false)
  })
})

describe('sfx player: playback', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('plays a one-shot, reports active, and releases its nodes when finished', async () => {
    const s = await setup()
    await s.engine.unlock()
    const h = s.player.play('uiPress')
    expect(h.active).toBe(true)
    expect(s.ctx.sources.length).toBeGreaterThan(0)
    expect(s.player.activeVoices).toBe(1)
    vi.advanceTimersByTime(2000)
    expect(s.player.activeVoices).toBe(0)
  })

  it('applies intensity as gain (quieter intensity = lower voice gain) and pan as a panner', async () => {
    const s = await setup()
    await s.engine.unlock()
    const gainsBefore = s.ctx.gains.length
    s.player.play('cardFlip', { intensity: 0, pan: 0.5 })
    const voiceGain = s.ctx.gains[gainsBefore]
    expect(voiceGain.gain.value).toBeCloseTo(10 ** ((-18 + (SFX_DEFS.cardFlip.trimDb ?? 0)) / 20), 6)
    expect(voiceGain.connections.some((c) => 'pan' in c)).toBe(true)
  })

  it('transposes with the pitch option', async () => {
    const s = await setup()
    await s.engine.unlock()
    s.player.play('scanPing', { pitch: 2 })
    const osc = s.ctx.sources.find((x) => 'frequency' in x) as FakeOscillator
    expect(osc.frequency.events[0].value).toBeCloseTo(1480 * 2, 6)
  })

  it('rate-limits spammy sounds by their minGapMs, then plays again', async () => {
    const s = await setup()
    await s.engine.unlock()
    const gap = SFX_DEFS.uiHover.minGapMs
    expect(s.player.play('uiHover').active).toBe(true)
    const n = s.ctx.sources.length
    s.advance(gap - 5)
    expect(s.player.play('uiHover').active).toBe(false)
    expect(s.ctx.sources.length).toBe(n)
    s.advance(10)
    expect(s.player.play('uiHover').active).toBe(true)
  })

  it('drops low-priority sounds first when the voice pool is full', async () => {
    const s = await setup({}, 3)
    await s.engine.unlock()
    for (let i = 0; i < 3; i++) {
      s.advance(1000)
      expect(s.player.play('summonWhoosh').active).toBe(true)
    }
    s.advance(1000)
    expect(s.player.play('blinkTick').active).toBe(false) // low priority, pool full
    s.advance(1000)
    expect(s.player.play('leverClunk').active).toBe(true) // normal priority still allowed
  })

  it('one-shots can be stopped early', async () => {
    const s = await setup()
    await s.engine.unlock()
    const h = s.player.play('thunderRumble')
    expect(h.active).toBe(true)
    h.stop(30)
    expect(h.active).toBe(false)
    vi.advanceTimersByTime(500)
    expect(s.player.activeVoices).toBe(0)
  })

  it('never throws into UI code when a builder fails; warns once and no-ops', async () => {
    const s = await setup()
    await s.engine.unlock()
    const def = SFX_DEFS.uiError as OneShotDef
    const original = def.build
    def.build = () => {
      throw new Error('boom')
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(() => s.player.play('uiError')).not.toThrow()
      s.advance(1000)
      expect(s.player.play('uiError').active).toBe(false)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(s.player.activeVoices).toBe(0)
    } finally {
      def.build = original
      warn.mockRestore()
    }
  })

  it('every registered sound can be played through the full player pipeline (valid automation end-to-end)', async () => {
    const s = await setup()
    await s.engine.unlock()
    for (const name of SFX_NAMES) {
      s.advance(5000)
      const h = s.player.play(name, { pitch: 1.1, pan: -0.2 })
      expect(h.active, name).toBe(true)
      h.stop(20)
    }
    vi.advanceTimersByTime(5000)
    expect(s.player.activeVoices).toBe(0)
  })
})

describe('sfx player: loops (ritualHum)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('start is idempotent, can be modulated, and stop fades out then frees everything', async () => {
    const s = await setup()
    await s.engine.unlock()
    const a = s.player.play('ritualHum', { intensity: 0.3 })
    const b = s.player.play('ritualHum')
    expect(b).toBe(a)
    expect(a.active).toBe(true)
    expect(() => a.setIntensity(0.9)).not.toThrow()
    const sources = s.ctx.sources.length
    s.player.play('ritualHum')
    expect(s.ctx.sources.length).toBe(sources) // no second hum

    a.stop(500)
    expect(a.active).toBe(false)
    expect(s.ctx.sources.every((x) => x.stopTime !== null)).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(s.player.activeVoices).toBe(0)

    // a fresh hum can start after the old one has stopped
    expect(s.player.play('ritualHum').active).toBe(true)
  })

  it('stop(name) and stopAll() end running loops', async () => {
    const s = await setup()
    await s.engine.unlock()
    const h = s.player.play('ritualHum')
    s.player.stop('ritualHum', 100)
    expect(h.active).toBe(false)
    const h2 = s.player.play('ritualHum')
    s.player.stopAll(100)
    expect(h2.active).toBe(false)
  })
})
