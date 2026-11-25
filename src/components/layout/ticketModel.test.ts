import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { RITES, initialJourney, reduceJourney, type JourneyAction, type JourneyState } from '@/state/journey'
import { carryLine, newlyDone, nextLabel, progressText, ticketHeadline, ticketRows } from './ticketModel'

const run = (actions: JourneyAction[]): JourneyState => actions.reduce(reduceJourney, initialJourney())
const started = (): JourneyAction => ({ type: 'start' })
const ev = (kind: string): JourneyAction => ({ type: 'event', kind })

describe('journey ticket view model', () => {
  it('a fresh run lists the five rites in order with Summon next and the rest waiting', () => {
    const s = run([started()])
    const rows = ticketRows(s)
    expect(rows.map((r) => r.id)).toEqual([...RITES])
    expect(rows.map((r) => r.numeral)).toEqual(['I', 'II', 'III', 'IV', 'V'])
    expect(rows.map((r) => r.stateLabel)).toEqual(['Next', 'Waiting', 'Waiting', 'Waiting', 'Waiting'])
    expect(progressText(s)).toBe('0/5')
    expect(ticketHeadline(s)).toBe('0 of 5 rites done. Next: Summon.')
  })

  it('ticks only on the real events and moves Next along', () => {
    const s = run([started(), ev('summon'), ev('personality')])
    expect(ticketRows(s).map((r) => r.state)).toEqual(['done', 'done', 'next', 'later', 'later'])
    expect(progressText(s)).toBe('2/5')
    expect(nextLabel(s)).toBe('Stitch')
    expect(run([started(), ev('poke'), ev('chat')]).done).toEqual([])
  })

  it('skipped is its own word and does not count as done', () => {
    const s = run([started(), { type: 'skip' }])
    expect(ticketRows(s)[0]?.stateLabel).toBe('Skipped')
    expect(progressText(s)).toBe('0/5')
    expect(nextLabel(s)).toBe('Possess')
  })

  it('the complete sentence appears only when all five are done by events', () => {
    const all = run([started(), ev('summon'), ev('personality'), ev('fusion'), ev('reelExport'), ev('haunt')])
    expect(ticketHeadline(all)).toBe('All five rites done. The creature is possessed.')
    expect(nextLabel(all)).toBeNull()
    const skipped = run([started(), ...RITES.map((): JourneyAction => ({ type: 'skip' }))])
    expect(ticketHeadline(skipped)).toBe('The path is finished. 0 of 5 rites done, 5 skipped.')
  })

  it('carryLine names the creature, or says honestly that there is none or it is missing', () => {
    expect(carryLine(null, null)).toBe('No creature yet. Summon makes one.')
    expect(carryLine('c1', 'Madame Squeez')).toBe('Carrying Madame Squeez.')
    expect(carryLine('c1', null)).toBe('The carried creature is not in this Crypt.')
  })

  it('newlyDone lists only additions', () => {
    expect(newlyDone(['summon'], ['summon', 'possess'])).toEqual(['possess'])
    expect(newlyDone(['summon'], ['summon'])).toEqual([])
  })

  it('property: the progress count always equals the number of done rows', () => {
    const action = fc.oneof(
      fc.constantFrom('summon', 'personality', 'fusion', 'reelExport', 'haunt', 'poke').map(ev),
      fc.constant<JourneyAction>({ type: 'skip' }),
    )
    fc.assert(
      fc.property(fc.array(action, { maxLength: 30 }), (actions) => {
        const s = run([started(), ...actions])
        const done = ticketRows(s).filter((r) => r.state === 'done').length
        expect(progressText(s)).toBe(`${done}/5`)
        expect(ticketRows(s).filter((r) => r.state === 'next').length).toBeLessThanOrEqual(1)
      }),
    )
  })
})
