import { describe, expect, it, vi } from 'vitest'
import { muteMediaPipeTelemetry } from './segment'

describe('muteMediaPipeTelemetry', () => {
  it('answers the MediaPipe telemetry URL locally and passes every other request through', async () => {
    const real = vi.fn(async () => new Response('real'))
    const scope = { fetch: real as unknown as typeof fetch }
    muteMediaPipeTelemetry(scope)
    const t = await scope.fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' })
    expect(t.status).toBe(204)
    expect(real).not.toHaveBeenCalled()
    const r = await scope.fetch(new URL('https://app.possessed.workers.dev/mediapipe/vision_wasm_internal.wasm'))
    expect(await r.text()).toBe('real')
    expect(real).toHaveBeenCalledTimes(1)
  })
})
