/**
 * Engine sentences may carry em or en dashes; UI copy never does (DESIGN_DIRECTION section 8).
 * A dash used as an aside becomes a sentence break and the next word is capitalised ("that, check" style asides included).
 */
export const noDash = (s: string): string =>
  s
    .replace(/\s*[—–]\s*(\p{Ll})?/gu, (_m, c: string | undefined) => `. ${c ? c.toUpperCase() : ''}`)
    .replace(/\.\s*\./g, '.')
    .trimEnd()
