/**
 * Hidden key sequences, as pure logic (no DOM, no React) so they are unit-testable in node.
 *
 *   const onKey = createKeyWatcher({ boo: BOO, konami: KONAMI }, (name) => ...)
 *   window.addEventListener('keydown', onKey, true)
 *
 * Rules: typing inside a text field never counts and breaks any sequence in progress (so "boo" typed into a search
 * box does nothing); holding a key (auto-repeat) is ignored; a bare Shift/Ctrl/Alt/Meta press is ignored but a chord
 * such as Ctrl+O breaks the sequence; letters match case-insensitively (Caps Lock, Shift+B).
 */

/** up up down down left right left right b a */
export const KONAMI: readonly string[] = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a']
export const BOO: readonly string[] = ['b', 'o', 'o']

export interface SequenceMatcher {
  /** feed one key; true when it completes the sequence (the buffer then restarts, so one run fires once) */
  push(key: string): boolean
  reset(): void
}

export function createSequenceMatcher(sequence: readonly string[]): SequenceMatcher {
  const n = sequence.length
  let buf: string[] = []
  return {
    push(key) {
      buf.push(key)
      if (buf.length > n) buf.shift()
      if (buf.length === n && buf.every((k, i) => k === sequence[i])) {
        buf = []
        return true
      }
      return false
    },
    reset() {
      buf = []
    },
  }
}

export interface KeyLike {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  repeat?: boolean
  isComposing?: boolean
  target?: unknown
}

const MODIFIER_KEYS = new Set(['shift', 'control', 'alt', 'meta', 'altgraph', 'capslock', 'os', 'fn'])
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'color', 'range'])
const TYPING_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider', 'listbox'])

/** True when the keystroke belongs to a text field, select, contenteditable or a widget that owns the arrow keys. */
export function isTypingTarget(target: unknown): boolean {
  const el = target as { tagName?: unknown; isContentEditable?: boolean; type?: unknown; getAttribute?: (n: string) => string | null } | null
  if (!el || typeof el.tagName !== 'string') return false
  const tag = el.tagName.toLowerCase()
  if (tag === 'textarea' || tag === 'select') return true
  if (tag === 'input') return !NON_TEXT_INPUTS.has(String(el.type ?? 'text').toLowerCase())
  if (el.isContentEditable) return true
  const role = el.getAttribute?.('role')
  return role != null && TYPING_ROLES.has(role.toLowerCase())
}

/** The token a keydown contributes to a sequence, or null when the event is not part of the conversation at all. */
export function keyToken(e: KeyLike): string | null {
  if (e.repeat || e.isComposing) return null
  const key = e.key.toLowerCase()
  if (MODIFIER_KEYS.has(key)) return null
  if (e.ctrlKey || e.metaKey || e.altKey) return 'chord'
  return key
}

/** One handler for any number of named sequences. Pass the keydown event straight in. */
export function createKeyWatcher(sequences: Record<string, readonly string[]>, onMatch: (name: string) => void): (e: KeyLike) => void {
  const matchers = Object.entries(sequences).map(([name, seq]) => [name, createSequenceMatcher(seq)] as const)
  return (e) => {
    if (isTypingTarget(e.target)) {
      matchers.forEach(([, m]) => m.reset())
      return
    }
    const token = keyToken(e)
    if (token === null) return
    for (const [name, m] of matchers) if (m.push(token)) onMatch(name)
  }
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Distance from a point to a box (0 when inside). */
export function distanceToBox(b: Box, p: { x: number; y: number }): number {
  return Math.hypot(Math.max(b.left - p.x, 0, p.x - b.right), Math.max(b.top - p.y, 0, p.y - b.bottom))
}

/**
 * Index of the box nearest to `p` among those that are big enough to be a creature (>= minSize both ways) and
 * inside the viewport; -1 when none. Ties go to the earlier box (document order), so the result is stable.
 */
export function pickNearest(boxes: readonly Box[], p: { x: number; y: number }, view: { width: number; height: number }, minSize = 24): number {
  let best = -1
  let bestD = Infinity
  boxes.forEach((b, i) => {
    if (b.right - b.left < minSize || b.bottom - b.top < minSize) return
    if (b.right < 0 || b.bottom < 0 || b.left > view.width || b.top > view.height) return
    const d = distanceToBox(b, p)
    if (d < bestD) {
      best = i
      bestD = d
    }
  })
  return best
}
