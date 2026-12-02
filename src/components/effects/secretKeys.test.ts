import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { BOO, KONAMI, createKeyWatcher, createSequenceMatcher, distanceToBox, isTypingTarget, keyToken, pickNearest, type Box, type KeyLike } from './secretKeys'

const el = (tagName: string, extra: Record<string, unknown> = {}, role?: string) => ({ tagName, ...extra, getAttribute: (n: string) => (n === 'role' && role ? role : null) })
const press = (key: string, extra: Partial<KeyLike> = {}): KeyLike => ({ key, target: el('BODY'), ...extra })
const run = (keys: KeyLike[]) => {
  const hits: string[] = []
  const watch = createKeyWatcher({ boo: BOO, konami: KONAMI }, (n) => hits.push(n))
  keys.forEach(watch)
  return hits
}
/** 'arrowup' -> the real KeyboardEvent.key 'ArrowUp' */
const arrowName = (k: string) => (k.startsWith('arrow') ? 'Arrow' + k.slice(5, 6).toUpperCase() + k.slice(6) : k)
const konamiKeys = () => KONAMI.map((k) => press(arrowName(k)))

describe('sequence matcher', () => {
  it('fires on the completing key only, once per run', () => {
    const m = createSequenceMatcher(BOO)
    expect(['b', 'o', 'o'].map((k) => m.push(k))).toEqual([false, false, true])
    expect(m.push('o')).toBe(false)
    expect(['b', 'o', 'o'].map((k) => m.push(k))).toEqual([false, false, true])
  })

  it('restarts correctly inside a typo ("bboo" still fires)', () => {
    const m = createSequenceMatcher(BOO)
    expect(['b', 'b', 'o', 'o'].map((k) => m.push(k)).at(-1)).toBe(true)
  })

  it('any random noise followed by the full sequence fires on the last key', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1, maxLength: 7 }), { maxLength: 40 }), (noise) => {
        for (const seq of [BOO, KONAMI]) {
          const m = createSequenceMatcher(seq)
          noise.forEach((k) => m.push(k))
          const fired = seq.map((k) => m.push(k))
          expect(fired.at(-1)).toBe(true)
        }
      }),
    )
  })

  it('a single wrong key anywhere in the Konami run means it never fires', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: KONAMI.length - 1 }), fc.constantFrom('x', 'enter', 'tab', 'arrowright', 'arrowup', 'a', 'b'), (i, wrong) => {
        fc.pre(wrong !== KONAMI[i])
        const m = createSequenceMatcher(KONAMI)
        const keys = KONAMI.map((k, j) => (j === i ? wrong : k))
        expect(keys.some((k) => m.push(k))).toBe(false)
      }),
    )
  })
})

describe('key watcher', () => {
  it('Konami fires once and only Konami (its b and a are not a boo)', () => {
    expect(run(konamiKeys())).toEqual(['konami'])
  })

  it('b-o-o fires boo, in either letter case', () => {
    expect(run([press('b'), press('o'), press('o')])).toEqual(['boo'])
    expect(run([press('B'), press('O'), press('O')])).toEqual(['boo'])
  })

  it('typing in a text field never counts, and breaks a run in progress', () => {
    const inInput = (key: string) => press(key, { target: el('INPUT', { type: 'text' }) })
    expect(run([inInput('b'), inInput('o'), inInput('o')])).toEqual([])
    expect(run([press('b'), press('o'), inInput('x'), press('o')])).toEqual([])
    expect(run([press('b'), press('o'), press('o', { target: el('TEXTAREA') })])).toEqual([])
    expect(run([press('b'), press('o'), press('o', { target: el('DIV', { isContentEditable: true }) })])).toEqual([])
    // typing in the box, then leaving it and giving the whole word outside: fires
    expect(run([inInput('b'), inInput('o'), inInput('o'), press('b'), press('o'), press('o')])).toEqual(['boo'])
  })

  it('a focused checkbox or button is not "typing"; a slider owns the arrow keys', () => {
    expect(isTypingTarget(el('INPUT', { type: 'checkbox' }))).toBe(false)
    expect(isTypingTarget(el('BUTTON'))).toBe(false)
    expect(isTypingTarget(el('SPAN', {}, 'slider'))).toBe(true)
    expect(isTypingTarget(el('INPUT', { type: 'search' }))).toBe(true)
    expect(isTypingTarget(el('INPUT'))).toBe(true)
    expect(isTypingTarget(el('SELECT'))).toBe(true)
    expect(isTypingTarget(null)).toBe(false)
  })

  it('works from a focused button (keyboard-only play) and ignores auto-repeat and bare modifiers', () => {
    const onButton = (key: string) => press(key, { target: el('BUTTON') })
    expect(run(KONAMI.map((k) => onButton(arrowName(k))))).toEqual(['konami'])
    expect(run([press('b'), press('o'), press('o', { repeat: true })])).toEqual([])
    expect(run([press('b'), press('Shift'), press('o'), press('o')])).toEqual(['boo'])
  })

  it('a chord (Ctrl+O) or an IME composition breaks the run', () => {
    expect(run([press('b'), press('o', { ctrlKey: true }), press('o')])).toEqual([])
    expect(keyToken({ key: 'o', isComposing: true })).toBeNull()
    expect(keyToken({ key: 'o', metaKey: true })).toBe('chord')
  })

  it('does not fire on a partial Konami or when something else is pressed between', () => {
    expect(run(konamiKeys().slice(0, 9))).toEqual([])
    const broken = konamiKeys()
    broken.splice(5, 0, press('Escape'))
    expect(run(broken)).toEqual([])
  })

  it('fires every time the run is repeated', () => {
    expect(run([...konamiKeys(), ...konamiKeys()])).toEqual(['konami', 'konami'])
  })
})

describe('nearest creature', () => {
  const view = { width: 1440, height: 900 }
  const box = (left: number, top: number, w = 200, h = 200): Box => ({ left, top, right: left + w, bottom: top + h })

  it('picks the closest box; inside a box is distance 0', () => {
    const boxes = [box(0, 0), box(600, 100), box(1100, 500)]
    expect(pickNearest(boxes, { x: 700, y: 200 }, view)).toBe(1)
    expect(pickNearest(boxes, { x: 1000, y: 450 }, view)).toBe(2)
    expect(distanceToBox(boxes[1], { x: 700, y: 200 })).toBe(0)
  })

  it('skips tiny and off-screen boxes, and answers -1 when nothing qualifies', () => {
    expect(pickNearest([box(10, 10, 12, 12), box(5000, 0), box(0, -500)], { x: 50, y: 50 }, view)).toBe(-1)
    expect(pickNearest([], { x: 0, y: 0 }, view)).toBe(-1)
  })

  it('property: the pick is never farther than any other qualifying box', () => {
    const arbBox = fc.record({ left: fc.integer({ min: -100, max: 1400 }), top: fc.integer({ min: -100, max: 860 }), w: fc.integer({ min: 24, max: 400 }), h: fc.integer({ min: 24, max: 400 }) })
    fc.assert(
      fc.property(fc.array(arbBox, { minLength: 1, maxLength: 12 }), fc.integer({ min: 0, max: 1440 }), fc.integer({ min: 0, max: 900 }), (rs, x, y) => {
        const boxes = rs.map((r) => box(r.left, r.top, r.w, r.h))
        const i = pickNearest(boxes, { x, y }, view)
        fc.pre(i >= 0)
        const d = distanceToBox(boxes[i], { x, y })
        for (const b of boxes) {
          const inView = !(b.right < 0 || b.bottom < 0 || b.left > view.width || b.top > view.height)
          if (inView) expect(distanceToBox(b, { x, y })).toBeGreaterThanOrEqual(d)
        }
      }),
    )
  })
})
