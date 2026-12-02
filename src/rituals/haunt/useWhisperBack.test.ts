import { describe, expect, it } from 'vitest'
import { InMemoryAdapter, rememberQuestion } from '@shared/whispers/whisperBack'
import { isGreetable, lastAsked, recallForGreeting } from './useWhisperBack'

const NOW = new Date('2026-12-02T10:00:00Z')

describe('Whisper Back greeting (F51)', () => {
  it('greets only after the opt-in, for the same product, while fresh', () => {
    const store = new InMemoryAdapter()
    rememberQuestion(store, 'p1', 'Is it vegan?', '2026-12-01T10:00:00Z')
    expect(recallForGreeting(store, 'p1', true, NOW)?.question).toBe('Is it vegan?')
    expect(recallForGreeting(store, 'p1', false, NOW)).toBeNull()
    expect(recallForGreeting(store, 'p2', true, NOW)).toBeNull()
    expect(recallForGreeting(store, 'p1', true, new Date('2027-02-01T10:00:00Z'))).toBeNull() // past 30 days
  })

  it('never greets with a question that scrubbing reduced to placeholders', () => {
    const store = new InMemoryAdapter()
    rememberQuestion(store, 'p1', 'mail me at asha.rao@example.com', '2026-12-01T10:00:00Z')
    const stored = store.load()[0]!.question
    expect(stored).not.toContain('@example.com') // the address itself was never kept
    expect(isGreetable('[email]')).toBe(false)
    expect(isGreetable('[phone] [email]')).toBe(false)
    expect(isGreetable('Is it vegan?')).toBe(true)
    expect(isGreetable('क्या यह शाकाहारी है?')).toBe(true)
  })

  it('lastAsked is the newest shopper line, never a cancelled one or a creature line', () => {
    const lines = [
      { who: 'shopper', text: 'first' },
      { who: 'creature', text: 'answer' },
      { who: 'shopper', text: 'second', cancelled: true },
    ]
    expect(lastAsked(lines)).toBe('first')
    expect(lastAsked([])).toBeUndefined()
  })

  it('forgetting leaves nothing to greet with', () => {
    const store = new InMemoryAdapter()
    rememberQuestion(store, 'p1', 'Is it vegan?', '2026-12-01T10:00:00Z')
    store.clear()
    expect(recallForGreeting(store, 'p1', true, NOW)).toBeNull()
  })
})
