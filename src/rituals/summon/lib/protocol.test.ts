import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { LoadedImage } from '@/engine/vision'
import { initialState, type Phase, type SummonState } from '../state/machine'
import type { Draft } from './draft'
import { protocolSteps } from './protocol'

const source = { id: 3, img: { width: 10, height: 10 } as LoadedImage, kind: 'upload' as const, name: 'a.png' }
const statuses = (s: Partial<SummonState>) => protocolSteps({ ...initialState, ...s }).map((x) => x.status)

describe('ritual protocol', () => {
  it('is all waiting before a photo arrives', () => {
    expect(statuses({})).toEqual(['waiting', 'waiting', 'waiting', 'waiting'])
  })

  it('marks isolation active only once the lab is cutting (a tap placed), never for a photo just lying there', () => {
    for (const phase of ['isolating', 'refine'] as Phase[]) {
      expect(statuses({ phase, source })[0]).toBe('active')
    }
    expect(statuses({ phase: 'review', source })[0]).toBe('waiting')
    expect(statuses({ phase: 'select', source })[0]).toBe('waiting')
    expect(statuses({ phase: 'select', source, prompts: [{ x: 0.5, y: 0.5, kind: 'add' }] })[0]).toBe('active')
  })

  it('says the isolation failed while an isolate error stands, never "in progress"', () => {
    const error = { where: 'isolate' as const, code: 'bad-mask:flat-frame', message: 'x' }
    expect(statuses({ phase: 'select', source, prompts: [{ x: 0.5, y: 0.5, kind: 'add' }], error })[0]).toBe('failed')
    expect(statuses({ phase: 'select', source, error: { ...error, where: 'upload' } })[0]).toBe('waiting')
  })

  it('follows the real identify and face state after acceptance', () => {
    const base = { source, accepted: true }
    expect(statuses({ ...base, phase: 'lifting', identify: { status: 'loading', forSource: 3 } })).toEqual(['done', 'active', 'waiting', 'waiting'])
    const draft = { anchorStatus: 'suggested' } as Draft
    expect(statuses({ ...base, phase: 'specimen', draft, identify: { status: 'done', forSource: 3 } })).toEqual(['done', 'done', 'active', 'waiting'])
    const confirmed = { anchorStatus: 'confirmed' } as Draft
    expect(statuses({ ...base, phase: 'saving', draft: confirmed, identify: { status: 'done', forSource: 3 } })).toEqual(['done', 'done', 'done', 'active'])
  })

  it('does not count an identify that ran for an older photo', () => {
    expect(statuses({ source, accepted: true, phase: 'specimen', identify: { status: 'done', forSource: 1 } })[1]).toBe('active')
  })

  it('never shows identify or face done before the isolation is accepted, and never fakes the body', () => {
    const phases: Phase[] = ['intro', 'camera', 'review', 'select', 'isolating', 'refine', 'lifting', 'specimen', 'saving']
    fc.assert(
      fc.property(
        fc.constantFrom(...phases),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom('idle', 'loading', 'done'),
        fc.constantFrom('suggested', 'adjusted', 'confirmed'),
        (phase, hasSource, accepted, idStatus, anchorStatus) => {
          const st = statuses({
            phase,
            source: hasSource ? source : null,
            accepted,
            identify: { status: idStatus as 'idle', forSource: 3 },
            draft: { anchorStatus } as Draft,
          })
          if (st[0] !== 'done') expect(st.slice(1).includes('done')).toBe(false)
          expect(st[3]).not.toBe('done') // the body step ends with navigation, it is never shown as done here
        },
      ),
    )
  })
})
