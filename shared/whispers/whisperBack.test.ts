import { describe, it, expect, beforeEach } from 'vitest'
import {
  rememberQuestion,
  recallQuestion,
  forgetAll,
  InMemoryAdapter,
  LocalStorageAdapter,
  type RememberedQuestion,
  DEFAULT_MAX_ENTRIES,
  DEFAULT_MAX_AGE_DAYS,
} from './whisperBack'

describe('whisperBack', () => {
  describe('rememberQuestion', () => {
    it('stores a scrubbed question for a product', () => {
      const adapter = new InMemoryAdapter()
      const now = '2026-11-25T12:00:00Z'

      rememberQuestion(adapter, 'prod-1', 'Does this contain nuts?', now)

      const entries = adapter._getEntries()
      expect(entries).toHaveLength(1)
      expect(entries[0].productId).toBe('prod-1')
      expect(entries[0].question).toBe('Does this contain nuts?')
      expect(entries[0].askedAt).toBe(now)
    })

    it('scrubs PII from the question before storing', () => {
      const adapter = new InMemoryAdapter()
      const now = '2026-11-25T12:00:00Z'

      rememberQuestion(adapter, 'prod-1', 'My email is test@example.com, is this vegan?', now)

      const entries = adapter._getEntries()
      expect(entries[0].question).toBe('My email is [email], is this vegan?')
      expect(entries[0].question).not.toContain('test@example.com')
    })

    it('updates timestamp when the same product asks again', () => {
      const adapter = new InMemoryAdapter()

      rememberQuestion(adapter, 'prod-1', 'First question', '2026-11-24T12:00:00Z')
      rememberQuestion(adapter, 'prod-1', 'Second question', '2026-11-25T12:00:00Z')

      const entries = adapter._getEntries()
      expect(entries).toHaveLength(1)
      expect(entries[0].question).toBe('Second question')
      expect(entries[0].askedAt).toBe('2026-11-25T12:00:00Z')
    })

    it('maintains separate entries for different products', () => {
      const adapter = new InMemoryAdapter()
      const now = '2026-11-25T12:00:00Z'

      rememberQuestion(adapter, 'prod-1', 'Question for product 1', now)
      rememberQuestion(adapter, 'prod-2', 'Question for product 2', now)

      const entries = adapter._getEntries()
      expect(entries).toHaveLength(2)
      expect(entries.find((e) => e.productId === 'prod-1')?.question).toBe('Question for product 1')
      expect(entries.find((e) => e.productId === 'prod-2')?.question).toBe('Question for product 2')
    })

    it('evicts oldest entry when cap is exceeded', () => {
      const adapter = new InMemoryAdapter()
      const maxEntries = 5

      // Add 6 entries (0-5)
      for (let i = 0; i < 6; i++) {
        rememberQuestion(
          adapter,
          `prod-${i}`,
          `Question ${i}`,
          `2026-11-${20 + i}T12:00:00Z`,
          maxEntries,
        )
      }

      const entries = adapter._getEntries()
      expect(entries).toHaveLength(5)
      // prod-0 should be evicted (oldest)
      expect(entries.find((e) => e.productId === 'prod-0')).toBeUndefined()
      // prod-1 through prod-5 should remain
      expect(entries.find((e) => e.productId === 'prod-1')).toBeDefined()
      expect(entries.find((e) => e.productId === 'prod-5')).toBeDefined()
    })

    it('evicts oldest entries when updating an existing product (no duplicate)', () => {
      const adapter = new InMemoryAdapter()
      const maxEntries = 3

      rememberQuestion(adapter, 'prod-1', 'Q1', '2026-11-20T12:00:00Z', maxEntries)
      rememberQuestion(adapter, 'prod-2', 'Q2', '2026-11-21T12:00:00Z', maxEntries)
      rememberQuestion(adapter, 'prod-3', 'Q3', '2026-11-22T12:00:00Z', maxEntries)

      // Update prod-1 (oldest) - should move to end, not evict anything
      rememberQuestion(adapter, 'prod-1', 'Q1 updated', '2026-11-23T12:00:00Z', maxEntries)

      let entries = adapter._getEntries()
      expect(entries).toHaveLength(3)
      expect(entries.find((e) => e.productId === 'prod-1')?.question).toBe('Q1 updated')

      // Add a new product - should evict prod-2 (now oldest)
      rememberQuestion(adapter, 'prod-4', 'Q4', '2026-11-24T12:00:00Z', maxEntries)

      entries = adapter._getEntries()
      expect(entries).toHaveLength(3)
      expect(entries.find((e) => e.productId === 'prod-2')).toBeUndefined()
    })

    it('accepts Date objects for timestamp', () => {
      const adapter = new InMemoryAdapter()
      const now = new Date('2026-11-25T12:00:00Z')

      rememberQuestion(adapter, 'prod-1', 'Question', now)

      const entries = adapter._getEntries()
      expect(entries[0].askedAt).toBe('2026-11-25T12:00:00.000Z')
    })

    it('uses DEFAULT_MAX_ENTRIES when not specified', () => {
      const adapter = new InMemoryAdapter()

      // Add more than the default cap
      for (let i = 0; i < DEFAULT_MAX_ENTRIES + 5; i++) {
        rememberQuestion(adapter, `prod-${i}`, `Question ${i}`, `2026-11-${20 + i}T12:00:00Z`)
      }

      const entries = adapter._getEntries()
      expect(entries.length).toBeLessThanOrEqual(DEFAULT_MAX_ENTRIES)
    })
  })

  describe('recallQuestion', () => {
    it('returns the stored question for a product', () => {
      const adapter = new InMemoryAdapter()
      const askedAt = '2026-11-25T12:00:00Z'

      rememberQuestion(adapter, 'prod-1', 'Is this gluten-free?', askedAt)

      const result = recallQuestion(adapter, 'prod-1', '2026-11-25T14:00:00Z')
      expect(result).not.toBeNull()
      expect(result?.productId).toBe('prod-1')
      expect(result?.question).toBe('Is this gluten-free?')
      expect(result?.askedAt).toBe(askedAt)
    })

    it('returns null for unknown product', () => {
      const adapter = new InMemoryAdapter()
      const now = '2026-11-25T12:00:00Z'

      const result = recallQuestion(adapter, 'unknown-prod', now)
      expect(result).toBeNull()
    })

    it('returns null when the question is older than maxAgeDays', () => {
      const adapter = new InMemoryAdapter()
      const askedAt = '2026-11-01T12:00:00Z' // 24 days ago

      rememberQuestion(adapter, 'prod-1', 'Old question', askedAt)

      // Default max age is 30 days, so 24 days should still be valid
      const resultRecent = recallQuestion(adapter, 'prod-1', '2026-11-25T12:00:00Z')
      expect(resultRecent).not.toBeNull()

      // 31 days later, should be expired
      const resultExpired = recallQuestion(adapter, 'prod-1', '2026-12-02T12:00:00Z', 30)
      expect(resultExpired).toBeNull()
    })

    it('respects custom maxAgeDays', () => {
      const adapter = new InMemoryAdapter()
      const askedAt = '2026-11-20T12:00:00Z' // 5 days ago

      rememberQuestion(adapter, 'prod-1', 'Question', askedAt)

      // 3 day max age - expired
      const resultExpired = recallQuestion(adapter, 'prod-1', '2026-11-25T12:00:00Z', 3)
      expect(resultExpired).toBeNull()

      // 10 day max age - valid
      const resultValid = recallQuestion(adapter, 'prod-1', '2026-11-25T12:00:00Z', 10)
      expect(resultValid).not.toBeNull()
    })

    it('uses DEFAULT_MAX_AGE_DAYS when not specified', () => {
      const adapter = new InMemoryAdapter()

      // Question asked DEFAULT_MAX_AGE_DAYS - 1 days ago (should be valid)
      const validDate = new Date('2026-11-25T12:00:00Z')
      validDate.setDate(validDate.getDate() - DEFAULT_MAX_AGE_DAYS + 1)

      rememberQuestion(adapter, 'prod-1', 'Question', validDate.toISOString())

      const result = recallQuestion(adapter, 'prod-1', '2026-11-25T12:00:00Z')
      expect(result).not.toBeNull()
    })

    it('accepts Date objects for now parameter', () => {
      const adapter = new InMemoryAdapter()
      const askedAt = '2026-11-25T10:00:00Z'

      rememberQuestion(adapter, 'prod-1', 'Question', askedAt)

      const result = recallQuestion(adapter, 'prod-1', new Date('2026-11-25T12:00:00Z'))
      expect(result).not.toBeNull()
    })

    it('returns the scrubbed question (not the raw input)', () => {
      const adapter = new InMemoryAdapter()

      rememberQuestion(adapter, 'prod-1', 'Call me at 555-123-4567, is this organic?', '2026-11-25T12:00:00Z')

      const result = recallQuestion(adapter, 'prod-1', '2026-11-25T14:00:00Z')
      expect(result?.question).toContain('[phone]')
      expect(result?.question).not.toContain('555-123-4567')
    })
  })

  describe('forgetAll', () => {
    it('clears all stored questions', () => {
      const adapter = new InMemoryAdapter()

      rememberQuestion(adapter, 'prod-1', 'Q1', '2026-11-25T12:00:00Z')
      rememberQuestion(adapter, 'prod-2', 'Q2', '2026-11-25T12:00:00Z')

      forgetAll(adapter)

      expect(adapter._getEntries()).toHaveLength(0)
    })

    it('makes recallQuestion return null', () => {
      const adapter = new InMemoryAdapter()

      rememberQuestion(adapter, 'prod-1', 'Question', '2026-11-25T12:00:00Z')
      forgetAll(adapter)

      const result = recallQuestion(adapter, 'prod-1', '2026-11-25T14:00:00Z')
      expect(result).toBeNull()
    })
  })

  describe('InMemoryAdapter', () => {
    it('starts empty', () => {
      const adapter = new InMemoryAdapter()
      expect(adapter.load()).toHaveLength(0)
    })

    it('persists entries across load/save', () => {
      const adapter = new InMemoryAdapter()

      const entries: RememberedQuestion[] = [
        { productId: 'p1', question: 'Q1', askedAt: '2026-11-25T12:00:00Z' },
      ]

      adapter.save(entries)
      const loaded = adapter.load()

      expect(loaded).toHaveLength(1)
      expect(loaded[0].productId).toBe('p1')

      // Should return a copy, not the same reference
      expect(loaded).not.toBe(entries)
    })

    it('clear removes all entries', () => {
      const adapter = new InMemoryAdapter()

      adapter.save([{ productId: 'p1', question: 'Q1', askedAt: '2026-11-25T12:00:00Z' }])
      adapter.clear()

      expect(adapter.load()).toHaveLength(0)
    })
  })

  describe('LocalStorageAdapter', () => {
    // Mock localStorage for Node.js environment
    const createMockLocalStorage = () => {
      const store: Record<string, string> = {}
      return {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => {
          store[key] = value
        },
        removeItem: (key: string) => {
          delete store[key]
        },
        clear: () => {
          Object.keys(store).forEach((k) => delete store[k])
        },
      }
    }

    beforeEach(() => {
      // @ts-expect-error Setting localStorage mock
      global.localStorage = createMockLocalStorage()
      // @ts-expect-error Setting window mock
      global.window = {}
    })

    it('starts empty', () => {
      const adapter = new LocalStorageAdapter()
      expect(adapter.load()).toHaveLength(0)
    })

    it('saves and loads entries', () => {
      const adapter = new LocalStorageAdapter()

      const entries: RememberedQuestion[] = [
        { productId: 'p1', question: 'Q1', askedAt: '2026-11-25T12:00:00Z' },
      ]

      adapter.save(entries)
      const loaded = adapter.load()

      expect(loaded).toHaveLength(1)
      expect(loaded[0].productId).toBe('p1')
    })

    it('ignores malformed JSON', () => {
      const adapter = new LocalStorageAdapter()
      localStorage.setItem('possessed_whisper_back', 'not valid json')

      const loaded = adapter.load()
      expect(loaded).toHaveLength(0)
    })

    it('ignores non-array data', () => {
      const adapter = new LocalStorageAdapter()
      localStorage.setItem('possessed_whisper_back', JSON.stringify({ not: 'an array' }))

      const loaded = adapter.load()
      expect(loaded).toHaveLength(0)
    })

    it('filters out invalid entries', () => {
      const adapter = new LocalStorageAdapter()
      const mixedData = [
        { productId: 'valid', question: 'Q', askedAt: '2026-11-25T12:00:00Z' },
        { productId: 123, question: 'Invalid - no string productId' }, // invalid productId
        { question: 'Missing productId' }, // missing productId
        { productId: 'p2', question: 456, askedAt: '2026-11-25T12:00:00Z' }, // invalid question
        { productId: 'p3', question: 'Q3', askedAt: 789 }, // invalid askedAt
        null,
        'string',
      ]

      localStorage.setItem('possessed_whisper_back', JSON.stringify(mixedData))

      const loaded = adapter.load()
      expect(loaded).toHaveLength(1)
      expect(loaded[0].productId).toBe('valid')
    })

    it('clear removes the stored data', () => {
      const adapter = new LocalStorageAdapter()

      adapter.save([{ productId: 'p1', question: 'Q1', askedAt: '2026-11-25T12:00:00Z' }])
      adapter.clear()

      expect(adapter.load()).toHaveLength(0)
    })

    it('handles unavailable localStorage gracefully', () => {
      // Remove the mock to simulate unavailable storage
      // @ts-expect-error Removing localStorage mock
      delete global.localStorage

      const adapter = new LocalStorageAdapter()

      // Should not throw
      expect(() => adapter.load()).not.toThrow()
      expect(adapter.load()).toHaveLength(0)

      expect(() => adapter.save([])).not.toThrow()
      expect(() => adapter.clear()).not.toThrow()
    })

    it('handles localStorage quota exceeded', () => {
      const adapter = new LocalStorageAdapter()

      // Override setItem to throw
      const originalSetItem = localStorage.setItem
      localStorage.setItem = () => {
        throw new Error('QuotaExceededError')
      }

      // Should not throw
      expect(() =>
        adapter.save([{ productId: 'p1', question: 'Q1', askedAt: '2026-11-25T12:00:00Z' }]),
      ).not.toThrow()

      // Restore
      localStorage.setItem = originalSetItem
    })

    it('works end-to-end with rememberQuestion/recallQuestion', () => {
      const adapter = new LocalStorageAdapter()
      const now = '2026-11-25T12:00:00Z'

      rememberQuestion(adapter, 'prod-1', 'Is this vegan?', now)

      const result = recallQuestion(adapter, 'prod-1', now)
      expect(result).not.toBeNull()
      expect(result?.question).toBe('Is this vegan?')
    })
  })

  describe('integration', () => {
    it('end-to-end: remember, recall, expire, forget', () => {
      const adapter = new InMemoryAdapter()

      // Remember a question
      rememberQuestion(adapter, 'prod-1', 'Does this have sugar?', '2026-11-20T12:00:00Z')

      // Recall it (within expiry window)
      const recent = recallQuestion(adapter, 'prod-1', '2026-11-25T12:00:00Z')
      expect(recent?.question).toBe('Does this have sugar?')

      // Expiry passes
      const expired = recallQuestion(adapter, 'prod-1', '2026-12-25T12:00:00Z')
      expect(expired).toBeNull()

      // Remember another
      rememberQuestion(adapter, 'prod-2', 'Is it organic?', '2026-11-25T12:00:00Z')
      expect(recallQuestion(adapter, 'prod-2', '2026-11-25T12:00:00Z')).not.toBeNull()

      // Forget all
      forgetAll(adapter)
      expect(recallQuestion(adapter, 'prod-2', '2026-11-25T12:00:00Z')).toBeNull()
    })

    it('scrubbing integration: PII is never stored', () => {
      const adapter = new InMemoryAdapter()

      const piiQuestions = [
        'My name is John and I want to know if this is vegan',
        'Contact me at john@example.com about ingredients',
        'My phone is 555-123-4567, is this gluten-free?',
        'My address is 123 Main St, what is the price?',
      ]

      piiQuestions.forEach((q, i) => {
        rememberQuestion(adapter, `prod-${i}`, q, '2026-11-25T12:00:00Z')
      })

      const entries = adapter._getEntries()

      entries.forEach((e) => {
        expect(e.question).not.toMatch(/John|john@example\.com|555-123-4567|123 Main St/)
        // Should contain placeholders instead
        const hasPlaceholder = /\[(?:name|email|phone|address)\]/.test(e.question)
        // At least some should have been scrubbed
        if (e.productId !== 'prod-3') {
          // prod-3 might not match address pattern
          expect(hasPlaceholder || e.question.includes('[phone]')).toBe(true)
        }
      })
    })
  })
})
