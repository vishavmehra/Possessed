import { describe, expect, it } from 'vitest'
import { persistFusion, type FusionStore, type FusionStoreKind } from './persist'
import type { FusionResult } from './runFusion'

const fakeResult = {
  cutoutBlobId: 'blob_c',
  maskBlobId: 'blob_m',
  cutoutBlob: new Blob(['c']),
  maskBlob: new Blob(['m']),
  product: { id: 'product_1' },
  creature: { id: 'creature_1' },
  fusion: { id: 'fusion_1' },
} as unknown as FusionResult

function recorder(failOn?: string) {
  const log: string[] = []
  const w = (kind: string, id: string) => async () => {
    if (failOn === kind) throw new Error(`disk full on ${kind}`)
    log.push(`put ${kind} ${id}`)
  }
  const store: FusionStore = {
    putBlob: (id) => w('blob', id)(),
    putProduct: (p) => w('product', p.id)(),
    putCreature: (c) => w('creature', c.id)(),
    putFusion: (f) => w('fusion', f.id)(),
    remove: async (kind: FusionStoreKind, id: string) => void log.push(`remove ${kind} ${id}`),
  }
  return { store, log }
}

describe('persistFusion', () => {
  it('writes blobs, product, creature, fusion in that order', async () => {
    const { store, log } = recorder()
    await persistFusion(fakeResult, store)
    expect(log).toEqual(['put blob blob_c', 'put blob blob_m', 'put product product_1', 'put creature creature_1', 'put fusion fusion_1'])
  })

  it.each(['product', 'creature', 'fusion'])('rolls back exactly what was written, newest first, when %s fails', async (failOn) => {
    const { store, log } = recorder(failOn)
    await expect(persistFusion(fakeResult, store)).rejects.toThrow(`disk full on ${failOn}`)
    const puts = log.filter((l) => l.startsWith('put'))
    const removes = log.filter((l) => l.startsWith('remove'))
    expect(removes).toEqual(puts.map((p) => p.replace('put', 'remove')).reverse())
    expect(log.some((l) => l.includes(`${failOn}_1`) && l.startsWith('remove'))).toBe(false) // the failed write was never recorded
  })
})
