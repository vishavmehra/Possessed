import { describe, expect, it, vi } from 'vitest'
import { createStageBridge, type StageHandles } from './riteStage'

const el = () => ({}) as HTMLDivElement
const handles = () => ({ salt: { progress: 0, intensity: 1 }, dissolve: { progress: 0, intensity: 1 }, ecto: { progress: 0, intensity: 1, scan: 0 }, post: null }) as StageHandles

describe('rite stage bridge', () => {
  it('whenCompiled fires once on compile, immediately when already compiled, and can be cancelled', () => {
    const b = createStageBridge(el())
    const late = vi.fn()
    const cancelled = vi.fn()
    b.whenCompiled(late)
    b.whenCompiled(cancelled)()
    expect(b.compiled).toBe(false)
    b.markCompiled(handles())
    expect(late).toHaveBeenCalledTimes(1)
    expect(cancelled).not.toHaveBeenCalled()
    expect(b.compiled).toBe(true)
    expect(b.handles?.salt.progress).toBe(0)
    const now = vi.fn()
    b.whenCompiled(now)
    expect(now).toHaveBeenCalledTimes(1)
    b.markCompiled(handles())
    expect(late).toHaveBeenCalledTimes(1)
  })

  it('whenFrames counts frames drawn after the call, not before', () => {
    const b = createStageBridge(el())
    b.tick()
    b.tick()
    const cb = vi.fn()
    b.whenFrames(2, cb)
    b.tick()
    expect(cb).not.toHaveBeenCalled()
    b.tick()
    expect(cb).toHaveBeenCalledTimes(1)
    b.tick()
    expect(cb).toHaveBeenCalledTimes(1)
    const off = vi.fn()
    b.whenFrames(1, off)()
    b.tick()
    expect(off).not.toHaveBeenCalled()
  })

  it('hand-off is refused until the stage has compiled and installed its handler', () => {
    const b = createStageBridge(el())
    const canvas = {} as HTMLCanvasElement
    const quad = { cx: 0, cy: 0, w: 1, h: 1 }
    const fn = vi.fn()
    b.setHandoff(fn)
    expect(b.handoff(canvas, quad)).toBe(false)
    b.markCompiled(handles())
    expect(b.handoff(canvas, quad)).toBe(true)
    expect(fn).toHaveBeenCalledWith(canvas, quad)
    b.reset()
    expect(b.compiled).toBe(false)
    expect(b.handles).toBeNull()
    expect(b.handoff(canvas, quad)).toBe(false)
  })

  it('a stage that is not compiled in time is abandoned once; a compiled one never is', () => {
    const late = createStageBridge(el())
    const onAbandon = vi.fn()
    const whenCompiled = vi.fn()
    late.onAbandon(onAbandon)
    late.whenCompiled(whenCompiled)
    late.abandon()
    late.abandon()
    expect(late.abandoned).toBe(true)
    expect(onAbandon).toHaveBeenCalledTimes(1)
    late.markCompiled(handles()) // it arrives anyway: nobody is listening any more
    expect(whenCompiled).not.toHaveBeenCalled()

    const ready = createStageBridge(el())
    ready.markCompiled(handles())
    ready.abandon()
    expect(ready.abandoned).toBe(false)
  })
})
